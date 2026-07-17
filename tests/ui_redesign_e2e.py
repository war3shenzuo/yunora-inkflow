from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SCREENSHOTS = ROOT / "tests" / "screenshots" / "ui-redesign"
SCREENSHOTS.mkdir(parents=True, exist_ok=True)
BASE_URL = "http://127.0.0.1:8787"

ROUTES = (
    ("dashboard", "/", "今天，写点真正值得留下的。"),
    ("studio", "/studio", "从一个好问题开始"),
    ("trends", "/trends", "别追热点，提前看见它。"),
    ("articles", "/articles", "所有内容，都有来路。"),
    ("knowledge", "/knowledge", "素材会过期，洞察可以沉淀。"),
    ("templates", "/templates", "让排版成为品牌的一部分。"),
    ("jobs", "/jobs", "把重复交给流程，把判断留给自己。"),
    ("settings", "/settings", "一次连接，持续分发。"),
    ("editor", "/articles/welcome-article", "告别空白页：把内容创作变成可复用的系统"),
)

MODAL_CHECKS = {
    "knowledge": ("添加素材", "添加素材"),
    "templates": ("新建模板", "新建模板"),
    "jobs": ("新建任务", "新建批量任务"),
    "settings": ("添加账号", "添加发布账号"),
    "editor": ("一键分发", "一键多平台分发"),
}


def inspect_shell(page):
    return page.locator(".app-shell").evaluate(
        """shell => {
            const main = document.querySelector('.main-content');
            const cards = Array.from(document.querySelectorAll('.metric-card, .paper-panel, .trend-card, .article-card, .template-card, .job-list, .job-summary article, .settings-panel, .ai-toolbar, .empty-state'));
            return {
                font: getComputedStyle(document.body).fontFamily,
                mainClientWidth: main?.clientWidth ?? 0,
                mainScrollWidth: main?.scrollWidth ?? 0,
                cardRadius: Math.max(0, ...cards.map(card => parseFloat(getComputedStyle(card).borderRadius) || 0)),
                background: getComputedStyle(document.body).backgroundColor,
            };
        }"""
    )


def run():
    console_errors = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            headless=True,
            executable_path=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        )
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.on("console", lambda message: console_errors.append(message.text) if message.type == "error" else None)

        for name, route, heading in ROUTES:
            page.goto(f"{BASE_URL}{route}")
            page.wait_for_load_state("networkidle")
            expect(page.get_by_text(heading, exact=True).first).to_be_visible(timeout=15_000)
            expect(page.locator(".sidebar")).to_be_visible()
            layout = inspect_shell(page)
            print(f"{name}: {layout}")
            assert "Geist" in layout["font"], f"{name} 应使用 Nova 的 Geist 字体"
            assert layout["mainScrollWidth"] <= layout["mainClientWidth"] + 2, f"{name} 不应横向溢出"
            assert layout["cardRadius"] >= 9, f"{name} 的主要面板应使用统一圆角"
            if name == "studio":
                controls_panel = page.locator(".studio-controls").bounding_box()
                preview_panel = page.locator(".studio-canvas").bounding_box()
                template_select = page.locator(".studio-controls .field-row").filter(has_text="排版模板").locator("select").bounding_box()
                humanize_toggle = page.locator(".studio-controls .toggle-field").filter(has_text="自然化编辑").bounding_box()
                assert controls_panel and preview_panel and template_select and humanize_toggle
                assert abs(controls_panel["height"] - preview_panel["height"]) <= 1, "创作配置面板与预览面板高度应一致"
                assert abs((controls_panel["y"] + controls_panel["height"]) - (preview_panel["y"] + preview_panel["height"])) <= 1, "创作配置面板与预览面板底部应对齐"
                assert abs(template_select["height"] - humanize_toggle["height"]) <= 1, "模板下拉框与自然化开关高度应一致"
                assert abs((template_select["y"] + template_select["height"]) - (humanize_toggle["y"] + humanize_toggle["height"])) <= 1, "模板下拉框与自然化开关底部应对齐"
            if name in MODAL_CHECKS:
                action, title = MODAL_CHECKS[name]
                page.get_by_role("button", name=action, exact=True).first.click()
                modal = page.locator(".modal")
                expect(modal).to_be_visible()
                expect(modal.get_by_text(title, exact=True)).to_be_visible()
                modal.get_by_role("button", name="关闭", exact=True).click()
                expect(modal).not_to_be_visible()
            page.screenshot(path=SCREENSHOTS / f"desktop-{name}.png", full_page=False)

        page.set_viewport_size({"width": 1306, "height": 912})
        page.goto(f"{BASE_URL}/studio")
        page.wait_for_load_state("networkidle")
        page.get_by_role("button", name="折叠侧栏").click()
        expect(page.locator(".app-shell")).to_have_class("app-shell sidebar-collapsed")
        page.wait_for_timeout(350)
        expect(page.locator(".sidebar-note")).to_be_hidden()
        expect(page.get_by_role("button", name="展开侧栏")).to_be_visible()
        sidebar_box = page.locator(".sidebar").bounding_box()
        icon_boxes = page.locator(".new-draft svg, .nav-link svg").evaluate_all(
            "icons => icons.map(icon => { const box = icon.getBoundingClientRect(); return { width: box.width, height: box.height }; })"
        )
        assert sidebar_box and abs(sidebar_box["width"] - 76) <= 1, "折叠侧栏宽度应为 76px"
        assert len(icon_boxes) == page.locator(".nav-link").count() + 1
        assert all(box["width"] >= 17 and box["height"] >= 17 for box in icon_boxes), "折叠侧栏的全部导航图标都应保持可见"
        page.screenshot(path=SCREENSHOTS / "sidebar-collapsed-1306x912.png", full_page=False)

        for name, route, heading in (ROUTES[0], ROUTES[1], ROUTES[3], ROUTES[7], ROUTES[8]):
            page.set_viewport_size({"width": 390, "height": 844})
            page.goto(f"{BASE_URL}{route}")
            page.wait_for_load_state("networkidle")
            expect(page.get_by_text(heading, exact=True).first).to_be_visible(timeout=15_000)
            expect(page.get_by_role("button", name="打开菜单")).to_be_visible()
            layout = inspect_shell(page)
            assert layout["mainScrollWidth"] <= layout["mainClientWidth"] + 2, f"移动端 {name} 不应横向溢出"
            if name == "settings":
                panel = page.locator(".settings-panel").first.bounding_box()
                assert panel and panel["width"] >= layout["mainClientWidth"] - 32, "移动端设置面板应占满可用宽度"
            page.screenshot(path=SCREENSHOTS / f"mobile-{name}.png", full_page=False)

        browser.close()

    assert not console_errors, f"Browser console errors: {console_errors}"
    print("UI REDESIGN E2E PASS: all routes, Nova tokens, desktop and mobile overflow checks")


if __name__ == "__main__":
    run()
