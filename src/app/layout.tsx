import Script from 'next/script';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* 核心修复：放回 head，并且删掉 strategy，让它使用默认的 afterInteractive，完美避开 React 的客户端安全检查 */}
        <Script src="https://telegram.org/js/telegram-web-app.js" />
      </head>
      <body style={{ margin: 0, padding: 0, background: '#0a0a0a' }}>
        {children}
      </body>
    </html>
  );
}