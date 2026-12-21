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

    # 6. Milestone 2 through the UI: purchases in batches (USD + INR), a shipment, weight split, finalise
    def record_purchase(product, supplier, qty, price, currency, rate=None, new_supplier=True, market="amazon_com"):
        page.goto(f"{BASE}/orders/{order_id}")
        page.locator(f"div[id^=item-]").filter(has_text=product).get_by_role("link", name="Record purchase").click()
        expect(page.get_by_role("heading", name="Record purchase")).to_be_visible()
        if new_supplier:
            page.get_by_label("Supplier", exact=False).first.select_option("")
            page.get_by_label("New supplier name").fill(supplier)
        else:
            page.get_by_label("Supplier", exact=False).first.select_option(label=supplier)
        page.get_by_label("Marketplace").select_option(market)
        page.get_by_label("Quantity bought").fill(qty)
        page.get_by_label("Currency").select_option(currency)
        page.get_by_label(re.compile("Price per unit")).fill(price)
        if rate:
            page.get_by_label(re.compile("Exchange rate")).fill(rate)
        page.click("button:has-text('Record purchase')")
        expect(page).to_have_url(re.compile(rf"/orders/{order_id}"))

    # Product A bought in two batches: 2 + 1 units at $50, ₹90/$
    record_purchase("Product A", "Acme Electronics US", "2", "50", "USD", "90", new_supplier=False)
    txt = page.inner_text("main")
    check("Bought 2 of 3" in txt, "first batch: 2 of 3 bought")
    check("Partially Purchased" in txt, "status: Partially Purchased")
    record_purchase("Product A", "Acme Electronics US", "1", "50", "USD", "90", new_supplier=False)
    record_purchase("Product B", "Local Seller", "2", "100", "INR", market="amazon_in")
    txt = page.inner_text("main")
    check("Fully Purchased" in txt, "status: Fully Purchased after all batches")
    check(psql("select count(*) from suppliers where name='Local Seller' and marketplace='amazon_in'") == "1", "new supplier saved from the purchase form")
    check("₹13,500.00" in txt and "₹200.00" in txt, "purchase costs ₹13,500 and ₹200")

    # USD with missing rate is refused
    page.goto(f"{BASE}/orders/{order_id}")
    page.locator("div[id^=item-]").filter(has_text="Product B").get_by_role("link", name="Record purchase").click()
    page.get_by_label("New supplier name").fill("X")
    page.get_by_label("Currency").select_option("USD")
    page.get_by_label(re.compile("Price per unit")).fill("10")
    page.get_by_label(re.compile("Exchange rate")).fill("0")
    page.click("button:has-text('Record purchase')")
    expect(page.get_by_text("Exchange rate must be greater than zero.")).to_be_visible()
    check(True, "a zero exchange rate is refused")

    # Purchase tracker
    page.goto(f"{BASE}/purchases")
    txt = page.inner_text("main")
    check("₹13,700.00" in txt, "purchase tracker total ₹13,700")

    # Shipment with ₹2,000, both products
    page.goto(f"{BASE}/logistics/new")
    page.get_by_label("Logistics company").fill("Agency")
    page.get_by_label("Total shipping + customs (₹)").fill("2000")
    page.get_by_label("Status").select_option("in_transit")
    page.get_by_label("Include Product A").check()
    page.get_by_label("Include Product B").check()
    txt = page.inner_text("main form")
    check("₹1,200.00" in txt and "₹800.00" in txt and "60.0%" in txt, "live split preview 60/40: ₹1,200 / ₹800")
    page.click("button:has-text('Create shipment')")
    expect(page).to_have_url(re.compile(r"/logistics/[0-9a-f-]{36}$"))
    ship_url = page.url
    check("SHP-2026-27-001" in page.inner_text("main"), "shipment numbered SHP-2026-27-001")

    page.goto(f"{BASE}/orders/{order_id}")
    txt = page.inner_text("main")
    check("In Transit" in txt, "order status follows the shipment: In Transit")
    for label, val in [("logistics A", "₹1,200.00"), ("profit A", "₹15,300.00"), ("profit B", "₹29,000.00"), ("gross profit", "₹44,300.00"), ("margin", "73.83%")]:
        check(val in txt, f"order page shows {label} {val}")
    check("Estimated" in txt, "profit stays Estimated until the shipment cost is finalised")

    # Finalise through the UI
    page.goto(ship_url)
    page.once("dialog", lambda d: d.accept())
    page.get_by_role("button", name="Finalise cost").click()
    expect(page.get_by_text("Cost finalised.")).to_be_visible()
    check(psql("select string_agg(allocated_cost_inr::text, ',' order by allocated_cost_inr) from shipment_items") == "800.00,1200.00", "finalised split stored: ₹800 + ₹1,200")
    page.get_by_role("button", name="Mark contents delivered to client").click()
    expect(page.get_by_text("Marked as delivered")).to_be_visible()

    page.goto(f"{BASE}/orders/{order_id}")
    txt = page.inner_text("main")
    check("₹44,300.00" in txt and "Final" in txt, "profit becomes Final once fully purchased and logistics finalised")
    check("Delivered" in txt, "status: Delivered after the shipment is handed over")
    page.screenshot(path=f"{SHOTS}/04-order-detail.png", full_page=True)

    # Product lookup handles an unreachable site honestly
    page.goto(f"{BASE}/orders/new")
    page.get_by_label("Customer's product link").fill("https://no-such-shop.invalid/item/1")
    page.get_by_role("button", name="Look up").click()
    expect(page.get_by_text(re.compile("couldn't be found|Lookup failed|refused"))).to_be_visible()
    check(page.get_by_label("Product name").input_value() == "", "failed lookup invents nothing")

    # 7. Edit order: remove a product that has purchases -> blocked, nothing saved
    page.goto(f"{BASE}/orders/{order_id}/edit")
    page.locator("button[aria-label='Remove product']").nth(1).click()
    page.click("button:has-text('Save changes')")
    expect(page.get_by_text("already has purchases")).to_be_visible()
    check(psql(f"select count(*) from order_items where order_id='{order_id}'") == "2", "removing a purchased product is refused and nothing changes")

    # 8. Manual status override is audited
    page.goto(f"{BASE}/orders/{order_id}")
    page.get_by_label("Order status").select_option("in_transit")
    page.wait_for_timeout(800)
    check(psql(f"select status||'/'||status_overridden from orders where id='{order_id}'") == "in_transit/true", "manual status override saved")
    check(int(psql(f"select count(*) from audit_log where table_name='orders' and record_id='{order_id}' and new_data->>'status'='in_transit'")) >= 1, "override recorded in the audit log")
    page.get_by_label("Order status").select_option("auto")
    page.wait_for_timeout(800)
    check(psql(f"select status||'/'||status_overridden from orders where id='{order_id}'") == "delivered/false", "back to automatic: Delivered")

    # 9. Dashboard + client profile figures
    page.goto(f"{BASE}/dashboard")
    txt = page.inner_text("main")
    check("₹44,300.00" in txt and "₹15,700.00" in txt and "₹13,700.00" in txt and "₹2,000.00" in txt, "dashboard totals: profit, purchase + logistics (13,700 + 2,000)")
    check("No tax invoices in this period." in txt, "dashboard: no invoices yet, so the sales chart says so")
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
    page.fill("input[name=gstin]", "03AAAFH1234B1Z7")
    page.fill("input[name=bank_account_no]", "12345678901")
    page.fill("input[name=bank_ifsc]", "BAD")
    page.click("button:has-text('Save settings')")
    expect(page.get_by_text("IFSC looks wrong")).to_be_visible()
    page.fill("input[name=bank_ifsc]", "ABCD0123456")
    page.fill("input[name=bank_branch]", "Main Branch, Testville")
    # upload a company stamp: a big image is shrunk in the browser before saving
    from PIL import Image, ImageDraw
    stamp = Image.new("RGBA", (900, 900), (0, 0, 0, 0))
    ImageDraw.Draw(stamp).ellipse((20, 20, 880, 880), outline=(83, 88, 170, 255), width=30)
    stamp.save(f"{SHOTS}/test-stamp.png")
    page.set_input_files("input[aria-label='Upload company stamp']", f"{SHOTS}/test-stamp.png")
    expect(page.get_by_text("Ready. Press Save settings to keep it.")).to_be_visible()
    page.click("button:has-text('Save settings')")
    expect(page.get_by_text("Settings saved.")).to_be_visible()
    check(psql("select bank_ifsc from company_settings") == "ABCD0123456", "settings saved after fixing IFSC")
    check(psql("select left(signature_url, 22) || length(signature_url)::text from company_settings").startswith("data:image/png;base64,"), "stamp saved as a shrunk image")
    check(int(psql("select length(signature_url) from company_settings")) < 300000, "stamp stays small")
    psql("update company_settings set logo_url = 'javascript:alert(1)'")  # direct DB junk must not survive a re-save through the form
    page.reload()
    page.click("button:has-text('Save settings')")
    expect(page.get_by_text("Upload a PNG, JPG or WebP image.")).to_be_visible()
    check(True, "a non-image logo value is refused")
    psql("update company_settings set logo_url = ''")

    # 10b. Milestone 3: other costs, net profit, a no-shipping product, Profit & Analytics
    page.goto(f"{BASE}/orders/{order_id}")
    oh = page.locator("div.rounded-xl").filter(has_text="Other costs for this order")
    oh.get_by_label("What for").fill("Bubble wrap and box")
    oh.get_by_label("Amount (₹)").fill("500")
    oh.get_by_role("button", name="Add cost").click()
    expect(page.get_by_text("Cost added.")).to_be_visible()
    page.reload()
    txt = page.inner_text("main")
    check("₹44,300.00" in txt and "₹43,800.00" in txt, "order overhead ₹500: gross ₹44,300 stays, net ₹43,800")
    check("₹5,100.00" in txt and "104.08%" in txt, "profit per unit ₹5,100 and markup 104.08% shown for Product A")

    # second order: bought in India, sent straight to the client
    page.goto(f"{BASE}/orders/new")
    page.select_option("main select >> nth=0", label="Example Client Pvt Ltd (M)")
    card = page.locator("main form > div.space-y-3 > div").nth(0)
    card.get_by_label("Product name").fill("Local Cable")
    card.get_by_label("Quantity").fill("1")
    card.get_by_label("Quoted price / unit (₹, ex-GST)").fill("1000")
    page.click("button:has-text('Create order')")
    expect(page).to_have_url(re.compile(r"/orders/[0-9a-f-]{36}$"))
    order2 = page.url.rsplit("/", 1)[1]
    page.get_by_role("link", name="Record purchase").click()
    page.get_by_label("New supplier name").fill("Local Seller 2")
    page.get_by_label("Marketplace").select_option("amazon_in")
    page.get_by_label("Currency").select_option("INR")
    page.get_by_label(re.compile("Price per unit")).fill("400")
    page.click("button:has-text('Record purchase')")
    expect(page).to_have_url(re.compile(rf"/orders/{order2}"))
    check("Estimated" in page.inner_text("main"), "unshipped product: Estimated until told there's no shipping cost")
    page.get_by_label(re.compile("No shipping cost")).check()
    page.wait_for_timeout(800)
    page.reload()
    txt = page.inner_text("main")
    check("Final" in txt and "₹600.00" in txt, "no-shipping product: Final, profit ₹600")

    # Analytics: general cost + totals
    page.goto(f"{BASE}/analytics")
    gen = page.locator("div.rounded-xl").filter(has_text="General business costs").last
    gen.get_by_label("Category").select_option("Professional fees (CA, legal)")
    gen.get_by_label("What for").fill("CA fees")
    gen.get_by_label("Amount (₹)").fill("1000")
    gen.get_by_role("button", name="Add cost").click()
    expect(page.get_by_text("Cost added.")).to_be_visible()
    page.reload()
    txt = page.inner_text("main")
    check("₹61,000.00" in txt, "analytics: sales ₹61,000 across both orders")
    check("₹44,900.00" in txt, "analytics: actual gross ₹44,900 (44,300 + 600)")
    check("₹43,400.00" in txt, "analytics: net ₹43,400 (44,900 − 500 order cost − 1,000 general)")
    page.screenshot(path=f"{SHOTS}/11-analytics.png", full_page=True)

    # 10c. Milestone 4: proforma → advance → tax invoice with advance → PDF → payments → order completes
    import urllib.request
    def issue(expect_no):
        page.once("dialog", lambda d: d.accept())
        page.get_by_role("button", name="Issue invoice").click()
        expect(page.get_by_text(f"Issued as {expect_no}.")).to_be_visible()

    page.goto(f"{BASE}/orders/{order_id}")
    page.get_by_role("link", name="Create proforma").click()
    expect(page.get_by_role("heading", name="New proforma invoice")).to_be_visible()
    txt = page.inner_text("main form")
    check("₹60,000.00" in txt and "₹10,800.00" in txt and "₹70,800.00" in txt, "proforma prefilled: taxable ₹60,000, IGST ₹10,800, total ₹70,800")
    check("Seventy Thousand Eight Hundred" in txt, "amount in words shown")
    page.get_by_role("button", name="Save draft").click()
    expect(page).to_have_url(re.compile(r"/invoices/[0-9a-f-]{36}$"))
    issue("2026-27/M/19")
    proforma_url = page.url
    rec = page.locator("div.rounded-xl").filter(has_text="Advance payments on this proforma")
    rec.get_by_label("Amount (₹)").fill("7080")
    rec.get_by_label("Reference / UTR").fill("UTR-ADV-1")
    rec.get_by_role("button", name="Record payment").click()
    expect(page.get_by_text("Payment recorded.")).to_be_visible()

    page.goto(f"{BASE}/orders/{order_id}")
    page.get_by_role("link", name="Create invoice").click()
    expect(page.get_by_role("heading", name="New invoice")).to_be_visible()
    check(page.get_by_label("Advance received (₹)").input_value() == "7080.00", "tax invoice picks up the ₹7,080 advance paid on the proforma")
    txt = page.inner_text("main form")
    check("₹63,720.00" in txt, "payable after advance ₹63,720")
    page.get_by_role("button", name="Save draft").click()
    expect(page).to_have_url(re.compile(r"/invoices/[0-9a-f-]{36}$"))
    inv_url = page.url
    check("DRAFT" in page.inner_text("main"), "draft shows a DRAFT watermark")
    issue("2026-27/M/20")
    txt = page.inner_text("main")
    check("Advance Received" in txt and "63,720.00" in txt and "Indian Rupees Sixty Three Thousand Seven Hundred Twenty Only" in txt, "invoice shows advance, payable ₹63,720 and amount in words")

    # PDF
    inv_id = inv_url.rsplit("/", 1)[1]
    resp = page.request.get(f"{BASE}/invoices/{inv_id}/pdf")
    ok_pdf = resp.status == 200 and resp.headers.get("content-type", "").startswith("application/pdf")
    open(f"{SHOTS}/invoice-20.pdf", "wb").write(resp.body())
    pdf_txt = subprocess.run(["pdftotext", "-layout", f"{SHOTS}/invoice-20.pdf", "-"], capture_output=True, text=True).stdout
    check(ok_pdf and "2026-27/M/20" in pdf_txt and "Advance Received" in pdf_txt and "63,720.00" in pdf_txt and "IGST" in pdf_txt, "PDF downloads with number, IGST, advance and payable")
    check("Sixty Three Thousand Seven Hundred Twenty" in pdf_txt, "PDF has the amount in words")
    check(b"/Subtype /Image" in resp.body() and "Main Branch, Testville" in pdf_txt, "PDF carries the stamp image and bank branch")
    check(page.locator("img[alt='Company stamp']").count() == 1, "on-screen invoice shows the stamp")

    # part payment, reversal, sent, final payment
    pay = page.locator("div.rounded-xl").filter(has_text="Payments can't be edited")
    pay.get_by_label("Amount (₹)").fill("30000")
    pay.get_by_role("button", name="Record payment").click()
    expect(page.get_by_text("Payment recorded.")).to_be_visible()
    page.reload()
    check("Partially paid" in page.inner_text("main"), "₹30,000 received: Partially paid")
    check(psql(f"select status from orders where id='{order_id}'") == "partially_paid", "order status: Partially Paid")
    page.once("dialog", lambda d: d.accept("Cheque bounced"))
    page.get_by_role("button", name="Reverse").first.click()
    page.wait_for_timeout(1200)
    page.reload()
    check(psql(f"select sum(amount) from payments where invoice_id='{inv_id}'") == "0.00", "reversal cancels the ₹30,000 (nothing deleted)")
    check(psql(f"select count(*) from payments where invoice_id='{inv_id}'") == "2", "both the payment and its reversal are kept")
    page.get_by_role("button", name="Mark as sent").click()
    expect(page.get_by_text("Marked as sent.")).to_be_visible()
    page.reload()
    pay = page.locator("div.rounded-xl").filter(has_text="Payments can't be edited")
    check(pay.get_by_label("Amount (₹)").input_value() == "63720.00", "payment form suggests the full balance ₹63,720")
    pay.get_by_role("button", name="Record payment").click()
    expect(page.get_by_text("Fully paid").first).to_be_visible()
    check(True, "invoice: Fully paid")
    check(psql(f"select status from orders where id='{order_id}'") == "completed", "order closes itself: Completed (delivered + sent + fully paid)")

    # a paid invoice can't be cancelled
    page.once("dialog", lambda d: d.accept("test"))
    page.get_by_role("button", name="Cancel invoice").click()
    expect(page.get_by_text(re.compile("Reverse them before cancelling"))).to_be_visible()
    check(True, "a paid invoice can't be cancelled until payments are reversed")
    page.screenshot(path=f"{SHOTS}/12-invoice.png", full_page=True)

    page.goto(f"{BASE}/payments")
    txt = page.inner_text("main")
    check("Nothing outstanding" in txt, "payments page: nothing outstanding")
    page.goto(f"{BASE}/settings")
    check("2026-27/M/21" in page.inner_text("main"), "settings: next invoice 2026-27/M/21 (running number)")

    # 10d. Milestone 5: dashboard period + charts, reports + exports, products, catalogue in the order form
    page.goto(f"{BASE}/dashboard")
    txt = page.inner_text("main")
    check("₹60,000.00" in txt and "₹10,800.00" in txt and "₹70,800.00" in txt, "dashboard: invoiced ₹60,000 ex-GST, GST ₹10,800, received ₹70,800 (advance + payments − reversal)")
    check("nothing owed" in txt, "dashboard: nothing outstanding today")
    top = page.locator("div.rounded-xl").filter(has_text="Top products")
    check("Product A" in top.inner_text() and "3 sold" in top.inner_text(), "top products lists Product A with 3 sold")
    check("Example Client Pvt Ltd" in page.locator("div.rounded-xl").filter(has_text="Top clients").inner_text(), "top clients lists the client")
    sales_card = page.locator("div.rounded-xl").filter(has_text="Invoiced sales by month")
    check(sales_card.locator("svg g[role=img]").count() >= 9, "monthly sales chart drawn for the financial year")
    bar = sales_card.locator("svg g[role=img][aria-label^='Dec 26']")
    check("₹60,000.00" in (bar.get_attribute("aria-label") or ""), "December bar carries ₹60,000 for screen readers")
    bar.hover()
    expect(sales_card.get_by_text("1 invoice", exact=True)).to_be_visible()
    check(True, "hovering a month shows its tooltip")
    sales_card.get_by_role("button", name="Table").click()
    check("Dec 26" in sales_card.inner_text() and "₹60,000.00" in sales_card.inner_text(), "chart's table view lists December ₹60,000")
    page.screenshot(path=f"{SHOTS}/13-dashboard-charts.png", full_page=True)
    page.get_by_label("Period").select_option("last_fy")
    page.get_by_role("button", name="Apply").click()
    expect(page).to_have_url(re.compile(r"period=last_fy"))
    txt = page.inner_text("main")
    check("FY 2025-26" in txt and "No tax invoices in this period." in txt, "last financial year: no invoices")
    page.locator("input[name=from]").fill("2026-12-01")
    check(page.get_by_label("Period").input_value() == "custom", "typing a date switches the period to Custom")

    page.goto(f"{BASE}/reports")
    txt = page.inner_text("main")
    check("2026-27/M/20" in txt and "2026-27/M/19" not in txt, "sales register lists the tax invoice, not the proforma")
    check("60,000.00" in txt and "10,800.00" in txt and "70,800.00" in txt, "sales register: taxable, IGST, total")
    with page.expect_download() as dl:
        page.get_by_role("link", name="Download Excel").click()
    path = f"{SHOTS}/sales-register.xlsx"
    dl.value.save_as(path)
    check(dl.value.suggested_filename.startswith("Heartways-Sales-register-2026-04-01-to-2027-03-31") and dl.value.suggested_filename.endswith(".xlsx"), "Excel file name names the report and period")
    out = subprocess.run([sys.executable, "-c", f"import openpyxl; ws=openpyxl.load_workbook({path!r}).active; print(ws['A5'].value, ws['F5'].value, ws['I5'].value, ws['K5'].value, ws['F6'].value)"], capture_output=True, text=True)
    out = out.stdout.strip() or out.stderr[-300:]
    check(out == "2026-27/M/20 60000 10800 70800 =SUM(F5:F5)", f"Excel: real numbers and a SUM total ({out})")
    csv = page.request.get(f"{BASE}/reports/export?r=payments&period=this_fy&format=csv").text()
    check("Reversal" in csv and "Advance (proforma)" in csv and "Total,,,,,,70800.00" in csv, "payments CSV: advance, reversal, total ₹70,800")
    check(page.request.get(f"{BASE}/reports/export?r=nope&format=csv").status == 400, "unknown report refused")
    page.get_by_role("link", name="HSN summary").click()
    expect(page).to_have_url(re.compile(r"r=hsn"))
    txt = page.inner_text("main")
    check("(no HSN)" in txt and "Some invoice lines have no HSN code" in txt, "HSN summary flags lines without HSN")
    page.get_by_role("link", name="Profit by order").click()
    expect(page).to_have_url(re.compile(r"r=profit"))
    txt = page.inner_text("main")
    check("ORD-2026-27-002" in txt and "44,900.00" in txt, "profit report: both orders, gross ₹44,900")
    page.get_by_role("link", name="Purchases", exact=True).click()
    expect(page).to_have_url(re.compile(r"r=purchases"))
    check("14,100.00" in page.inner_text("main"), "purchase register total ₹14,100 (13,700 + 400)")
    page.screenshot(path=f"{SHOTS}/14-reports.png", full_page=True)

    page.goto(f"{BASE}/products")
    page.get_by_role("link", name="Product A").click()
    expect(page).to_have_url(re.compile(r"/products/[0-9a-f-]{36}$"))
    expect(page.get_by_text("Sales history")).to_be_visible()
    txt = page.inner_text("main")
    check("ORD-2026-27-001" in txt and "₹10,000.00" in txt and "Acme Electronics US" in txt, "product page: sales and purchase history")
    page.get_by_label("HSN code").fill("12")
    page.get_by_role("button", name="Save product").click()
    expect(page.get_by_text("HSN codes are 4 to 8 digits.")).to_be_visible()
    page.get_by_label("HSN code").fill("85444299")
    page.get_by_role("button", name="Save product").click()
    expect(page.get_by_text("Product saved.")).to_be_visible()
    check(True, "product HSN saved, bad HSN refused")
    page.screenshot(path=f"{SHOTS}/15-product.png", full_page=True)
    page.goto(f"{BASE}/orders/new")
    card = page.locator("main form > div.space-y-3 > div").nth(0)
    card.get_by_label("Product name").fill("product a")
    expect(card.get_by_text("From your catalogue · last sold at ₹10,000.00")).to_be_visible()
    check(card.get_by_label("Product name").input_value() == "Product A" and card.get_by_label("HSN code").input_value() == "85444299" and card.get_by_label("Weight per unit (kg)").input_value() == "2", "order form picks the catalogue product and fills HSN and weight")
    check(card.get_by_label("Quoted price / unit (₹, ex-GST)").input_value() == "", "catalogue never fills in the price")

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
