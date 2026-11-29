# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: page-keepalive.spec.ts >> يتحمّل التطبيق بدون أخطاء في وحدة التحكم عند التنقل الداخلي بين المسارات
- Location: tests/browser/page-keepalive.spec.ts:54:1

# Error details

```
Error: browserType.launch: Executable doesn't exist at /home/af7e243d70b1613d780683967f922c564c184de46ee2602f376510d67458f427/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell
╔════════════════════════════════════════════════════════════╗
║ Looks like Playwright was just installed or updated.       ║
║ Please run the following command to download new browsers: ║
║                                                            ║
║     pnpm exec playwright install                           ║
║                                                            ║
║ <3 Playwright Team                                         ║
╚════════════════════════════════════════════════════════════╝
```