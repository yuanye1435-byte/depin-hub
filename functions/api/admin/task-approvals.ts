import { HttpError, noStoreJsonResponse, unknownErrorToResponse } from '../utils/http';
import { authorizeAdminRequest } from '../utils/admin';
import { recordAdminOperatorHistory } from '../utils/admin-operator-history';
import {
  getTaskApprovalHistory,
  getTaskApprovalRecord,
  recordTaskApproval,
  type TaskApprovalStatus,
} from '../utils/task-approval';

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized : null;
}

function isApprovalStatus(value: unknown): value is TaskApprovalStatus {
  return value === 'pending' || value === 'approved' || value === 'rejected';
}

function normalizeTaskIdList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const uniqueTaskIds = new Set<string>();
  for (const item of value) {
    const normalized = typeof item === 'number' || typeof item === 'string'
      ? String(item).trim()
      : '';

    if (normalized) {
      uniqueTaskIds.add(normalized);
    }
  }

  return Array.from(uniqueTaskIds);
}

type BulkReasonGroupKind = 'success' | 'skipped' | 'missing';

type BulkReasonGroup = {
  code: string;
  label: string;
  kind: BulkReasonGroupKind;
  tasks: Array<{ id: number; title: string }>;
};

function getBulkReasonLabel(code: string): string {
  switch (code) {
    case 'approval_updated_pending':
      return '已更新为 pending';
    case 'approval_updated_approved':
      return '已更新为 approved';
    case 'approval_updated_rejected':
      return '已更新为 rejected';
    case 'skipped_same_status_and_reason':
      return '状态与备注未变化，跳过';
    case 'missing_task':
      return '任务不存在';
    default:
      return code;
  }
}

function groupBulkOutcomeTasks(
  groups: BulkReasonGroup[],
  kind: BulkReasonGroupKind,
  code: string,
  task: { id: number; title: string },
) {
  const existing = groups.find((group) => group.code === code && group.kind === kind);
  if (existing) {
    existing.tasks.push(task);
    return;
  }

  groups.push({
    code,
    label: getBulkReasonLabel(code),
    kind,
    tasks: [task],
  });
}

function buildBulkReasonGroupsResponse(groups: BulkReasonGroup[]) {
  return groups.map((group) => ({
    code: group.code,
    label: group.label,
    kind: group.kind,
    count: group.tasks.length,
    tasks: group.tasks,
  }));
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const url = new URL(request.url);
    const taskId = url.searchParams.get('task_id');

    if (!taskId) {
      throw new HttpError(400, '缺少 task_id');
    }

    const task = await env.DB.prepare(`
      SELECT id, title, type, link
      FROM tasks
      WHERE id = ?
      LIMIT 1
    `).bind(taskId).first();

    if (!task) {
      throw new HttpError(404, '任务不存在');
    }

    const approval = await getTaskApprovalRecord(env.DB, taskId);
    const approvalHistory = await getTaskApprovalHistory(env.DB, taskId);

    return noStoreJsonResponse({
      task: {
        id: Number(task.id),
        title: task.title,
        type: task.type,
        link: task.link ?? null,
      },
      approval,
      approval_history: approvalHistory,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}

export async function onRequestPost(context: any) {
  const { request, env } = context;
  const unauthorized = authorizeAdminRequest(request, env);
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const body = await request.json();
    const taskId = body?.task_id;
    const taskIds = normalizeTaskIdList(body?.task_ids);
    const status = normalizeOptionalString(body?.status)?.toLowerCase();
    const reason = normalizeOptionalString(body?.reason);

    if (!isApprovalStatus(status)) {
      throw new HttpError(400, 'status 必须是 pending、approved 或 rejected');
    }

    if (taskIds.length > 0) {
      const updatedTasks: Array<{ id: number; title: string }> = [];
      const missingTaskIds: string[] = [];
      const reasonGroups: BulkReasonGroup[] = [];
      let skippedCount = 0;

      for (const currentTaskId of taskIds) {
        const task = await env.DB.prepare(`
          SELECT id, title
          FROM tasks
          WHERE id = ?
          LIMIT 1
        `).bind(currentTaskId).first();

        if (!task) {
          missingTaskIds.push(currentTaskId);
          groupBulkOutcomeTasks(reasonGroups, 'missing', 'missing_task', {
            id: Number(currentTaskId),
            title: `任务 #${currentTaskId}`,
          });
          continue;
        }

        const currentApproval = await getTaskApprovalRecord(env.DB, currentTaskId);
        const nextReason = reason || null;
        if (currentApproval.status === status && (currentApproval.reason || null) === nextReason) {
          skippedCount += 1;
          groupBulkOutcomeTasks(reasonGroups, 'skipped', 'skipped_same_status_and_reason', {
            id: Number(task.id),
            title: task.title,
          });
          continue;
        }

        await recordTaskApproval(env.DB, currentTaskId, {
          status,
          reason,
          reviewedBy: 'admin-token',
        });

        updatedTasks.push({
          id: Number(task.id),
          title: task.title,
        });
        groupBulkOutcomeTasks(reasonGroups, 'success', `approval_updated_${status}`, {
          id: Number(task.id),
          title: task.title,
        });
      }

      const responsePayload = {
        success: true,
        bulk: true,
        status,
        updated_tasks: updatedTasks,
        missing_task_ids: missingTaskIds,
        reason_groups: buildBulkReasonGroupsResponse(reasonGroups),
        summary: {
          requested: taskIds.length,
          processed: taskIds.length - missingTaskIds.length,
          updated: updatedTasks.length,
          skipped: skippedCount,
          missing: missingTaskIds.length,
        },
        message: `批量审核完成：已更新 ${updatedTasks.length} 个任务${skippedCount ? `，跳过 ${skippedCount} 个任务` : ''}${missingTaskIds.length ? `，缺失 ${missingTaskIds.length} 个任务` : ''}`,
      };

      await recordAdminOperatorHistory(env.DB, {
        kind: 'approval',
        title: '批量审核结果',
        status_label: status,
        actor: 'admin-token',
        message: responsePayload.message,
        summary: responsePayload.summary,
        updated_tasks: responsePayload.updated_tasks,
        missing_task_ids: responsePayload.missing_task_ids,
        reason_groups: responsePayload.reason_groups,
      });

      return noStoreJsonResponse(responsePayload);
    }

    if (!taskId) {
      throw new HttpError(400, '缺少 task_id');
    }

    const task = await env.DB.prepare(`
      SELECT id, title
      FROM tasks
      WHERE id = ?
      LIMIT 1
    `).bind(taskId).first();

    if (!task) {
      throw new HttpError(404, '任务不存在');
    }

    const approval = await recordTaskApproval(env.DB, taskId, {
      status,
      reason,
      reviewedBy: 'admin-token',
    });
    const approvalHistory = await getTaskApprovalHistory(env.DB, taskId);

    return noStoreJsonResponse({
      success: true,
      task: {
        id: Number(task.id),
        title: task.title,
      },
      approval,
      approval_history: approvalHistory,
      message: `任务审核状态已更新为 ${status}`,
    });
  } catch (err: unknown) {
    return unknownErrorToResponse(err);
  }
}
