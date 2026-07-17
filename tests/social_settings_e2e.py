from playwright.sync_api import expect, sync_playwright


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)
        original_settings = page.request.get("http://127.0.0.1:8787/api/settings").json()
        try:
            page.goto("http://127.0.0.1:8787/settings#social")
            page.wait_for_load_state("networkidle")
            expect(page.get_by_role("heading", name="科技社交关注", exact=True)).to_be_visible()
            expect(page.get_by_text("Simon Willison", exact=True)).to_be_visible()
            expect(page.locator(".social-follow-list article", has_text="OpenAI News")).to_be_visible()
            expect(page.get_by_text("等待配置 X Token", exact=True).first).to_be_visible()

            page.get_by_role("button", name="新增关注").click()
            modal = page.locator(".modal")
            expect(modal.get_by_role("heading", name="新增科技关注源")).to_be_visible()
            modal.get_by_role("button", name="RSS", exact=True).click()
            modal.get_by_label("显示名称").fill("端到端测试 AI 官博")
            modal.get_by_label("RSS / Atom 地址").fill("https://example.com/ai-feed.xml")
            modal.get_by_label("这是官方账号").check()
            modal.get_by_role("button", name="保存关注源").click()
            expect(page.locator(".social-follow-list article", has_text="端到端测试 AI 官博")).to_be_visible()
            saved = page.request.get("http://127.0.0.1:8787/api/settings").json()
            assert any(item["name"] == "端到端测试 AI 官博" and item["type"] == "rss" for item in saved["socialFollows"])
        finally:
            page.request.put("http://127.0.0.1:8787/api/settings", data=original_settings)
            browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("SOCIAL SETTINGS E2E PASS: defaults visible and custom RSS follow persisted")


if __name__ == "__main__":
    run()
