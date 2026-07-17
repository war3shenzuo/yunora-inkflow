from pathlib import Path
from playwright.sync_api import sync_playwright, expect


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOTS = ROOT / "tests" / "screenshots"
SCREENSHOTS.mkdir(parents=True, exist_ok=True)


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)

        page.goto("http://127.0.0.1:8787")
        page.wait_for_load_state("networkidle")
        expect(page.get_by_text("今天，写点真正值得留下的。")).to_be_visible()
        expect(page.get_by_text("昀光墨流", exact=True)).to_be_visible()
        page.screenshot(path=SCREENSHOTS / "dashboard.png", full_page=True)

        page.get_by_role("link", name="创作工坊", exact=True).click()
        page.wait_for_load_state("networkidle")
        page.get_by_placeholder("例如：AI 搜索正在改变内容分发").fill("AI 助手如何改变小团队的内容生产")
        page.get_by_role("button", name="生成并保存初稿").click()
        expect(page.get_by_text("初稿已保存", exact=True)).to_be_visible(timeout=15000)
        page.wait_for_timeout(650)
        page.screenshot(path=SCREENSHOTS / "studio-result.png", full_page=True)
        page.get_by_role("button", name="进入编辑器").click()
        page.wait_for_load_state("networkidle")
        title = page.get_by_label("文章标题")
        title.fill("AI 助手正在重写小团队的内容工作流")
        expect(page.get_by_placeholder("https://example.com/cover.jpg")).to_be_visible()
        page.get_by_role("button", name="保存", exact=True).click()
        expect(page.get_by_text("文章已保存")).to_be_visible()

        page.get_by_role("link", name="素材文库", exact=True).click()
        page.wait_for_load_state("networkidle")
        page.get_by_role("button", name="添加素材").first.click()
        page.get_by_label("素材标题").fill("团队内容复盘笔记")
        page.get_by_label("正文内容").fill("过去三个月，我们记录了选题、资料整理、初稿、编辑与发布五个环节。最大的损耗不是写作，而是上下文反复丢失。")
        page.get_by_label("标签 用逗号分隔").fill("团队, 工作流")
        page.get_by_role("button", name="保存素材").click()
        expect(page.get_by_text("团队内容复盘笔记").first).to_be_visible()
        page.screenshot(path=SCREENSHOTS / "knowledge.png", full_page=True)

        page.get_by_role("link", name="模板管理", exact=True).click()
        page.wait_for_load_state("networkidle")
        expect(page.get_by_text("编辑部特写")).to_be_visible()
        page.get_by_role("button", name="新建模板").click()
        page.get_by_label("模板名称").fill("E2E 验证模板")
        page.get_by_label("说明").fill("浏览器测试创建的模板")
        page.get_by_role("button", name="保存模板").click()
        expect(page.get_by_text("E2E 验证模板").first).to_be_visible()

        page.get_by_role("link", name="批量与定时", exact=True).click()
        page.wait_for_load_state("networkidle")
        page.get_by_role("button", name="新建任务").click()
        page.get_by_label("任务名称 可选").fill("浏览器批量验收")
        page.get_by_label("选题列表 每行一个，最多 20 个").fill("内容团队如何减少重复劳动")
        page.get_by_role("button", name="立即加入队列").click()
        expect(page.get_by_text("浏览器批量验收").first).to_be_visible()

        page.get_by_role("link", name="热点雷达", exact=True).click()
        expect(page.get_by_text("别追热点，提前看见它。")).to_be_visible()
        expect(page.locator(".trend-card").first).to_be_visible(timeout=15000)
        page.screenshot(path=SCREENSHOTS / "trends.png", full_page=True)

        page.get_by_role("link", name="系统设置", exact=True).click()
        page.wait_for_load_state("networkidle")
        expect(page.get_by_text("一次连接，持续分发。")).to_be_visible()
        expect(page.get_by_label("运行模式")).to_have_value("demo")

        page.get_by_role("button", name="添加账号").click()
        modal = page.locator(".modal")
        modal.get_by_role("button", name="头条号", exact=True).click()
        modal.get_by_label("账号名称").fill("E2E 头条号")
        modal.get_by_role("button", name="保存账号").click()
        expect(page.get_by_text("E2E 头条号", exact=True)).to_be_visible()

        page.get_by_role("button", name="添加账号").click()
        modal = page.locator(".modal")
        modal.get_by_role("button", name="小红书", exact=True).click()
        modal.get_by_label("账号名称").fill("E2E 小红书")
        modal.get_by_role("button", name="保存账号").click()
        expect(page.get_by_text("E2E 小红书", exact=True)).to_be_visible()
        page.screenshot(path=SCREENSHOTS / "settings-publishing.png", full_page=True)

        page.get_by_role("link", name="内容中心", exact=True).click()
        page.get_by_text("AI 助手正在重写小团队的内容工作流", exact=True).click()
        page.get_by_role("button", name="一键分发").click()
        expect(page.get_by_text("E2E 头条号", exact=True)).to_be_visible()
        expect(page.get_by_text("E2E 小红书", exact=True)).to_be_visible()
        page.get_by_role("button", name="分发到 2 个账号").click()
        expect(page.get_by_text("多平台分发完成", exact=True)).to_be_visible(timeout=15000)
        expect(page.get_by_text("[演练] 已模拟提交到头条号", exact=True)).to_be_visible()
        expect(page.get_by_text("[演练] 已模拟提交到小红书", exact=True)).to_be_visible()
        page.screenshot(path=SCREENSHOTS / "multi-distribution.png", full_page=True)
        page.locator(".modal-actions").get_by_role("button", name="关闭", exact=True).click()

        page.set_viewport_size({"width": 390, "height": 844})
        page.reload()
        page.wait_for_load_state("networkidle")
        page.get_by_role("button", name="打开菜单").click()
        expect(page.get_by_role("link", name="创作工坊", exact=True)).to_be_visible()
        page.wait_for_timeout(350)
        page.screenshot(path=SCREENSHOTS / "mobile-menu.png", full_page=True)

        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("E2E PASS: dashboard, studio, editor, knowledge, templates, jobs, trends, account setup, multi-channel distribution, responsive menu")


if __name__ == "__main__":
    run()
