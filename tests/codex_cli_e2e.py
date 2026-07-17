import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOT = ROOT / "tests" / "screenshots" / "codex-cli-settings.png"


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        page.goto("http://127.0.0.1:8787/settings")
        page.wait_for_load_state("networkidle")

        expect(page.get_by_text("一次连接，持续分发。")).to_be_visible()
        page.get_by_label("运行模式").select_option("codex-cli")
        expect(page.get_by_text("Codex CLI 状态", exact=True)).to_be_visible()
        expect(page.get_by_text(re.compile(r"当前(已|未)启用"))).to_be_visible()
        expect(page.get_by_text(re.compile(r"CLI (可调用|不可用)"))).to_be_visible()
        expect(page.get_by_text(re.compile(r"生图(已|未)启用"))).to_be_visible()
        expect(page.get_by_text("gpt-image-2", exact=False).first).to_be_visible()
        expect(page.get_by_text(re.compile(r"Codex SDK.*(已登录|ChatGPT 登录)"))).to_be_visible()
        expect(page.get_by_text(re.compile(r"@openai/codex-sdk"))).to_be_visible()
        expect(page.get_by_label("Codex 模型（可选）")).to_be_visible()
        expect(page.get_by_text(re.compile(r"不会读取或保存 Codex 登录令牌"))).to_be_visible()

        page.get_by_role("button", name="重新检测").click()
        expect(page.get_by_role("button", name="重新检测")).to_be_enabled(timeout=15_000)
        page.screenshot(path=SCREENSHOT, full_page=True)
        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("CODEX CLI E2E PASS: provider option, enabled state, availability, security note, refresh")


if __name__ == "__main__":
    run()
