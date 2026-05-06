import { jsonResponse } from './utils/http';

export async function onRequestGet() {
  return jsonResponse({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
}
