import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOT = ROOT / "tests" / "screenshots" / "codex-imagegen-editor.png"


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1280, "height": 920})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        settings_response = page.request.put("http://127.0.0.1:8787/api/settings", data={"provider": "codex-cli"})
        assert settings_response.ok, "测试前应成功启用 Codex CLI"
        articles = page.request.get("http://127.0.0.1:8787/api/articles").json()
        assert articles, "测试前至少需要一篇文章"
        page.goto(f"http://127.0.0.1:8787/articles/{articles[0]['id']}")
        page.wait_for_load_state("networkidle")

        expect(page.get_by_role("button", name="AI 生成封面")).to_be_visible()
        page.get_by_role("button", name="AI 生成封面").click()
        expect(page.get_by_text("Codex AI 生成封面", exact=True)).to_be_visible()
        expect(page.get_by_text("Codex ImageGen 已启用", exact=True)).to_be_visible()
        expect(page.get_by_text("模型 gpt-image-2", exact=False)).to_be_visible()
        expect(page.get_by_text("编辑部", exact=True)).to_be_visible()
        expect(page.get_by_text("公众号", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name=re.compile(r"小红书\s+3:4"))).to_be_visible()
        expect(page.get_by_role("button", name="生成并设为封面")).to_be_enabled()
        page.screenshot(path=SCREENSHOT, full_page=False)

        page.get_by_role("button", name="取消").click()
        expect(page.get_by_text("Codex AI 生成封面", exact=True)).not_to_be_visible()
        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("CODEX IMAGEGEN E2E PASS: status, styles, aspect ratios, generation action")


if __name__ == "__main__":
    run()
