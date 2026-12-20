"""
End-to-end browser test: sign in, create the spec's sample order for Example Client Pvt Ltd through the real UI,
then check the numbers the app shows. Screenshots go to $SHOTS (default /tmp/shots).

Requires: the app on :3000 pointed at tests/e2e/mini-supabase.mjs, and DATABASE_URL for seeding purchases
(the Purchase/Logistics screens arrive in Milestone 2, so those rows are inserted directly for now).
"""
import os, re, subprocess, sys
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE", "http://localhost:3000")
SHOTS = os.environ.get("SHOTS", "/tmp/shots")
DB = os.environ["DATABASE_URL"]
os.makedirs(SHOTS, exist_ok=True)
failures = []

def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        failures.append(msg)

def psql(sql):
    return subprocess.run(["psql", DB, "-tA", "-c", sql], capture_output=True, text=True, check=True).stdout.strip()

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    page = browser.new_page(viewport={"width": 1366, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Login page + sign in
    page.goto(f"{BASE}/dashboard")
    check("/login" in page.url, "signed-out visitor is sent to /login")
    page.screenshot(path=f"{SHOTS}/01-login.png")
    page.fill("input[name=email]", "owner@test.in")
    page.fill("input[name=password]", "wrong-password")
    page.click("button:has-text('Sign in')")
    expect(page.get_by_text("Wrong email or password.")).to_be_visible()
    check(True, "wrong password shows an error")
    page.fill("input[name=password]", "password123")
    page.click("button:has-text('Sign in')")
    expect(page).to_have_url(re.compile(r"/dashboard"))
    check("/dashboard" in page.url, "owner signs in and lands on the dashboard")
    expect(page.get_by_text("Settings still need")).to_be_visible()
    check(True, "dashboard warns about missing bank details")
    page.screenshot(path=f"{SHOTS}/02-dashboard-empty.png", full_page=True)

    # 2. Clients list shows seeded Example Client Pvt Ltd
    page.goto(f"{BASE}/clients")
    expect(page.get_by_role("link", name="Example Client Pvt Ltd")).to_be_visible()
    check(True, "Example Client Pvt Ltd is in the client list")

    # 3. Add a second client with a bad GSTIN, then fix it
    page.goto(f"{BASE}/clients/new")
    page.fill("input[name=company_name]", "Test Punjab Traders")
    page.fill("input[name=gstin]", "03ABC")
    page.fill("input[name=invoice_series]", "P")
    page.click("button:has-text('Add client')")
    expect(page.get_by_text("GSTIN format looks wrong")).to_be_visible()
    check(True, "invalid GSTIN is rejected with a clear message")
    page.fill("input[name=gstin]", "03AAAFH1234B1Z7")
    page.fill("input[name=invoice_series]", "M")
    page.click("button:has-text('Add client')")
    expect(page.get_by_text("Another client already uses this invoice series letter.")).to_be_visible()
    check(True, "duplicate invoice series is rejected")
    page.fill("input[name=invoice_series]", "P")
    page.click("button:has-text('Add client')")
    expect(page).to_have_url(re.compile(r"/clients/[0-9a-f-]{36}$"))
    check(psql("select state_code from clients where company_name='Test Punjab Traders'") == "03", "state code filled from GSTIN (03)")
    check(psql("select code from clients where company_name='Test Punjab Traders'") == "CL-002", "rejected saves don't use up client codes (CL-002)")

    # 4. Supplier
    page.goto(f"{BASE}/suppliers/new")
    page.fill("input[name=name]", "Acme Electronics US")
    page.select_option("select[name=marketplace]", "amazon_com")
    page.fill("input[name=country]", "USA")
    page.click("button:has-text('Add supplier')")
    expect(page).to_have_url(re.compile(r"/suppliers/[0-9a-f-]{36}$"))
    check(True, "supplier created")

    # 5. Create the spec's sample order through the form
    page.goto(f"{BASE}/orders/new")
    page.select_option("select >> nth=0", label="Example Client Pvt Ltd (M)")
    def fill_line(idx, name, qty, price, weight):
        card = page.locator("form > div.space-y-3 > div").nth(idx)
        card.get_by_label("Product name").fill(name)
        card.get_by_label("Quantity").fill(qty)
        card.get_by_label("Quoted price / unit (₹, ex-GST)").fill(price)
        if weight:
            card.get_by_label("Weight per unit (kg)").fill(weight)
    fill_line(0, "Product A", "3", "10000", "2")
    page.click("button:has-text('Add another product')")
    fill_line(1, "Product B", "2", "15000", "")
    expect(page.get_by_text("1 product has no weight yet")).to_be_visible()
    check(True, "missing weight warning shows on the order form")
    page.locator("form > div.space-y-3 > div").nth(1).get_by_label("Weight per unit (kg)").fill("2")
    body = page.inner_text("main form")
    check("₹60,000.00" in body and "₹10,800.00" in body and "₹70,800.00" in body, "form shows subtotal ₹60,000, IGST ₹10,800, total ₹70,800")
    check("IGST" in body, "Punjab → Maharashtra uses IGST")
    check("10 kg" in body, "total shipment weight 10 kg")
    page.screenshot(path=f"{SHOTS}/03-order-form.png", full_page=True)
    page.click("button:has-text('Create order')")
    expect(page).to_have_url(re.compile(r"/orders/[0-9a-f-]{36}$"))
    order_id = page.url.rsplit("/", 1)[1]
    check(page.get_by_role("heading", name=re.compile(r"ORD-2026-27-001")).is_visible(), "order number ORD-2026-27-001 assigned")
    txt = page.inner_text("main")
    check("Estimated" in txt, "profit marked Estimated before purchases")
    check("Order Received" in txt or "Procurement Pending" in txt, "status set automatically")

    # 6. Seed purchases + finalised shipment (UI arrives in Milestone 2), then check the profit shown
    psql(f"""
      insert into purchases (order_item_id, supplier_name, marketplace, quantity, unit_price, currency, exchange_rate, rate_source)
        select id, 'Acme Electronics US', 'amazon_com', 3, 50, 'USD', 90, 'manual' from order_items where order_id='{order_id}' and product_name='Product A';
      insert into purchases (order_item_id, supplier_name, marketplace, quantity, unit_price, currency, exchange_rate)
        select id, 'Local', 'amazon_in', 2, 100, 'INR', 1 from order_items where order_id='{order_id}' and product_name='Product B';
      insert into shipments (shipment_no, provider, total_cost_inr, status) values ('SHP-1', 'Agency', 2000, 'draft');
      insert into shipment_items (shipment_id, order_item_id, quantity, unit_weight_kg)
        select (select id from shipments where shipment_no='SHP-1'), id, quantity, unit_weight_kg from order_items where order_id='{order_id}';
    """)
    page.reload()
    txt = page.inner_text("main")
    for label, val in [("purchase A", "₹13,500.00"), ("purchase B", "₹200.00"), ("logistics A", "₹1,200.00"), ("logistics B", "₹800.00"),
                       ("profit A", "₹15,300.00"), ("profit B", "₹29,000.00"), ("landed", "₹15,700.00"), ("gross profit", "₹44,300.00"), ("margin", "73.83%")]:
        check(val in txt, f"order page shows {label} {val}")
    check("Estimated" in txt, "still Estimated while the shipment cost is a draft")
    check(psql(f"select status from orders where id='{order_id}'") == "fully_purchased", "status updates to Fully Purchased when purchases are complete")

    # finalise shipment with the stored allocation -> Final
    psql(f"""
      update shipment_items si set allocated_cost_inr = case oi.product_name when 'Product A' then 1200 else 800 end
        from order_items oi where oi.id = si.order_item_id and oi.order_id='{order_id}';
      update shipments set status='finalised', finalised_at=now() where shipment_no='SHP-1';
    """)
    page.reload()
    txt = page.inner_text("main")
    check("₹44,300.00" in txt and "Final" in txt, "profit becomes Final once fully purchased and logistics finalised")
    page.screenshot(path=f"{SHOTS}/04-order-detail.png", full_page=True)

    # 7. Edit order: remove a product that has purchases -> blocked, nothing saved
    page.goto(f"{BASE}/orders/{order_id}/edit")
    page.locator("button[aria-label='Remove product']").nth(1).click()
    page.click("button:has-text('Save changes')")
    expect(page.get_by_text("already has purchases")).to_be_visible()
    check(psql(f"select count(*) from order_items where order_id='{order_id}'") == "2", "removing a purchased product is refused and nothing changes")

    # 8. Manual status override is audited
    page.goto(f"{BASE}/orders/{order_id}")
    page.select_option("select", "in_transit")
    page.wait_for_timeout(800)
    check(psql(f"select status||'/'||status_overridden from orders where id='{order_id}'") == "in_transit/true", "manual status override saved")
    check(int(psql(f"select count(*) from audit_log where table_name='orders' and record_id='{order_id}' and new_data->>'status'='in_transit'")) >= 1, "override recorded in the audit log")
    page.select_option("select", "auto")
    page.wait_for_timeout(800)
    check(psql(f"select status||'/'||status_overridden from orders where id='{order_id}'") == "fully_purchased/false", "back to automatic: Fully Purchased")

    # 9. Dashboard + client profile figures
    page.goto(f"{BASE}/dashboard")
    txt = page.inner_text("main")
    check("₹60,000.00" in txt and "₹44,300.00" in txt and "₹13,700.00" in txt and "₹2,000.00" in txt, "dashboard totals: sales, profit, purchase, logistics")
    page.screenshot(path=f"{SHOTS}/05-dashboard.png", full_page=True)
    page.goto(f"{BASE}/clients")
    page.get_by_role("link", name="Example Client Pvt Ltd").click()
    expect(page.get_by_text("Order history")).to_be_visible()
    txt = page.inner_text("main")
    check("₹44,300.00" in txt and "ORD-2026-27-001" in txt, "client profile shows order history and profit")
    page.screenshot(path=f"{SHOTS}/06-client.png", full_page=True)

    # 10. Settings: series table shows next M invoice = 19; save bank details
    page.goto(f"{BASE}/settings")
    check("2026-27/M/19" in page.inner_text("main"), "settings shows next invoice 2026-27/M/19")
    page.fill("input[name=bank_account_no]", "12345678901")
    page.fill("input[name=bank_ifsc]", "BAD")
    page.click("button:has-text('Save settings')")
    expect(page.get_by_text("IFSC looks wrong")).to_be_visible()
    page.fill("input[name=bank_ifsc]", "ABCD0123456")
    page.click("button:has-text('Save settings')")
    expect(page.get_by_text("Settings saved.")).to_be_visible()
    check(psql("select bank_ifsc from company_settings") == "ABCD0123456", "settings saved after fixing IFSC")

    # 11. Mobile layout
    m = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    m.context.add_cookies(page.context.cookies())
    m.goto(f"{BASE}/dashboard")
    check(m.locator("nav.fixed").is_visible(), "mobile bottom navigation visible")
    m.screenshot(path=f"{SHOTS}/07-mobile-dashboard.png", full_page=True)
    m.goto(f"{BASE}/orders/{order_id}")
    m.screenshot(path=f"{SHOTS}/08-mobile-order.png", full_page=True)
    m.goto(f"{BASE}/orders/new")
    m.screenshot(path=f"{SHOTS}/09-mobile-new-order.png", full_page=True)
    m.get_by_role("button", name="More").click()
    m.screenshot(path=f"{SHOTS}/10-mobile-menu.png")

    # 12. Staff account: locked until approved, can't open settings
    page.context.clear_cookies()
    page.goto(f"{BASE}/login")
    page.click("text=Create an account")
    page.fill("input[name=full_name]", "Partner")
    page.fill("input[name=email]", "partner@test.in")
    page.fill("input[name=password]", "password123")
    page.click("button:has-text('Create account')")
    expect(page).to_have_url(re.compile(r"/pending"))
    check(True, "second sign-up waits for approval")
    psql("update profiles set active = true where email='partner@test.in'")
    page.goto(f"{BASE}/settings")
    check("denied=1" in page.url, "staff are redirected away from Settings")
    page.goto(f"{BASE}/orders/{order_id}")
    check("₹44,300.00" in page.inner_text("main"), "approved staff can see orders")

    check(not errors, f"no browser JS errors ({errors[:2]})")
    browser.close()

print(f"\n{'ALL PASSED' if not failures else str(len(failures)) + ' FAILED'}")
sys.exit(1 if failures else 0)
