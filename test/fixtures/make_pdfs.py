"""The statements the PDF reader is tried on: every bank, name and figure invented. Run by hand (reportlab, and a DejaVu font); the PDFs are kept."""
import io, os, sys
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pdf")
os.makedirs(OUT, exist_ok=True)
W, H = A4
pdfmetrics.registerFont(TTFont("DV", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
def new(name, **k): return canvas.Canvas(os.path.join(OUT, name + ".pdf"), pagesize=A4, invariant=1, **k)
def m(c): return f"{abs(c)/100:,.2f}"

# 1. debit, credit and balance columns; two pages, the balance carried from one to the next; text that runs over; a footer on each page
def columns(name, enc=None, drop=None):
    c = new(name, encrypt=enc) if enc else new(name)
    tx = [("01/12/2026", ["SALARY ACME SDN BHD"], 900000), ("02/12/2026", ["HOME LOAN INSTALMENT", "REF 8830021"], -210050), ("03/12/2026", ["STREAMING 8812"], -5500)]
    tx += [(f"{4+i//3:02d}/12/2026", [f"KEDAI RIA {i:03d}", "KUALA LUMPUR 3.50 KM"] if i % 4 == 0 else [f"KEDAI RIA {i:03d}"], -(1000 + i * 37)) for i in range(48)]
    tx += [("28/12/2026", ["TRANSFER TO SAVINGS"], -100000), ("31/12/2026", ["INTEREST PAID"], 131)]
    bal = opening = 520000
    def top(page):
        c.setFont("Helvetica-Bold", 15); c.drawString(40, H - 50, "Meridian Bank")
        c.setFont("Helvetica", 8); c.drawString(40, H - 64, "Level 5, 12 Invented Road, 50000 Kuala Lumpur"); c.drawRightString(W - 40, H - 50, f"Page {page} of 2")
        c.drawString(40, H - 84, "Account number: 5123 0098 4471"); c.drawString(40, H - 96, "Statement period: 01/12/2026 to 31/12/2026")
        c.setFont("Helvetica-Bold", 8); y = H - 125
        c.drawString(40, y, "Date"); c.drawString(105, y, "Description"); c.drawRightString(380, y, "Debit (RM)"); c.drawRightString(460, y, "Credit (RM)"); c.drawRightString(550, y, "Balance (RM)"); c.line(40, y - 4, 550, y - 4)
        c.setFont("Helvetica", 8); return y - 16
    y = top(1); c.drawString(105, y, "Opening balance"); c.drawRightString(550, y, m(bal)); y -= 13; page = 1
    for k, (d, t, a) in enumerate(tx):
        if y < 90 and page == 1:
            c.drawString(105, y, "Balance carried forward"); c.drawRightString(550, y, m(bal)); c.drawString(40, 40, "Meridian Bank Berhad (000000-X). Member of an invented scheme up to MYR 250,000.00"); c.showPage(); page = 2; y = top(2)
            c.drawString(105, y, "Balance brought forward"); c.drawRightString(550, y, m(bal)); y -= 13
        bal += a
        if drop == k: continue
        c.drawString(40, y, d); c.drawString(105, y, t[0]); c.drawRightString(380 if a < 0 else 460, y, m(a)); c.drawRightString(550, y, m(bal)); y -= 11
        for more in t[1:]: c.drawString(105, y, more); y -= 11
        y -= 3
    y -= 6; c.setFont("Helvetica-Bold", 8); c.drawString(105, y, "Closing balance"); c.drawRightString(550, y, m(bal)); y -= 13
    c.drawString(105, y, "Total"); c.drawRightString(380, y, m(sum(a for _, _, a in tx if a < 0))); c.drawRightString(460, y, m(sum(a for _, _, a in tx if a > 0)))
    c.save()
columns("columns"); columns("locked", enc=StandardEncryption("quokka1990", ownerPassword="someone", strength=128)); columns("line-missing", drop=5)

# 2. one amount column with its sign after it, both languages, a face of its own, the text under each line
c = new("signs"); c.setFont("DV", 7)
c.drawString(300, H - 60, "TARIKH PENYATA / STATEMENT DATE : 31/12/26"); c.drawString(300, H - 72, "NOMBOR AKAUN / ACCOUNT NUMBER : 1640-22-7781")
y = H - 110
for x, a, b in ((40, "TARIKH MASUK", "ENTRY DATE"), (110, "BUTIR URUSNIAGA", "TRANSACTION DESCRIPTION"), (340, "JUMLAH URUSNIAGA", "TRANSACTION AMOUNT"), (460, "BAKI PENYATA", "STATEMENT BALANCE")): c.drawString(x, y, a); c.drawString(x, y - 9, b)
y -= 26; c.drawString(110, y, "BEGINNING BALANCE"); c.drawRightString(540, y, "1,250.10"); bal = 125010
for d, t, a in (("01/12/26", ["TRANSFER FROM A/C", "NURUL INVENTED *", "Rent share"], 60000), ("05/12/26", ["SALE DEBIT", "WARUNG CIK SITI"], -1250), ("05/12/26", ["PROFIT PAID"], 50), ("19/12/26", ["TRANSFER TO A/C", "AHMAD REKAAN *"], -118000), ("31/12/26", ["SERVICE CHARGE"], -100)):
    y -= 14; bal += a; amt = f"{abs(a)/100:,.2f}"; amt = amt[1:] if amt.startswith("0.") else amt
    c.drawString(40, y, d); c.drawString(110, y, t[0]); c.drawRightString(420, y, amt + ("+" if a > 0 else "-")); c.drawRightString(540, y, m(bal))
    for q in t[1:]: y -= 9; c.drawString(114, y, q)
y -= 16; c.drawString(110, y, "ENDING BALANCE :"); c.drawRightString(540, y, m(bal)); y -= 12
c.drawString(110, y, "TOTAL CREDIT :"); c.drawRightString(540, y, "600.50"); y -= 12; c.drawString(110, y, "TOTAL DEBIT :"); c.drawRightString(540, y, "1,193.50"); c.save()

# 3. a card: two days to a line and no year, money back marked CR, foreign money in the text, the year turning between two lines, boxes of figures
c = new("card"); c.setFont("Times-Bold", 14); c.drawString(40, H - 50, "Atlas Platinum Card"); c.setFont("Times-Roman", 9)
for i, (a, b) in enumerate((("Statement Date", "05 JAN 2027"), ("Payment Due Date", "25 JAN 2027"), ("Credit Limit (RM)", "20,000.00"), ("Minimum Payment (RM)", "60.00"))): c.drawString(40 + i * 130, H - 80, a); c.drawString(40 + i * 130, H - 92, b)
for i, (a, b) in enumerate((("Previous Balance", "1,240.00"), ("Payments / Credits", "1,300.00"), ("Purchases", "1,310.40"), ("New Balance", "1,250.40"))): c.drawString(40 + i * 130, H - 115, a); c.drawString(40 + i * 130, H - 127, b)
y = H - 160; c.drawString(40, y, "Posting Date"); c.drawString(110, y, "Transaction Date"); c.drawString(200, y, "Transaction Description"); c.drawRightString(540, y, "Amount (RM)"); y -= 14
c.drawString(200, y, "5555 5555 5555 4444"); y -= 14
for a, b, t, f, v in (("10 DEC", "08 DEC", "SHOE HOUSE KL", None, "300.00"), ("14 DEC", "12 DEC", "PAPERBACKS ONLINE  SINGAPORE", "SGD 24.90", "85.40"), ("20 DEC", "20 DEC", "PAYMENT - THANK YOU", None, "1,240.00CR"), ("02 JAN", "31 DEC", "HOTEL REKAAN PENANG", None, "925.00"), ("03 JAN", "02 JAN", "REFUND SHOE HOUSE KL", None, "60.00 CR")):
    c.drawString(40, y, a); c.drawString(110, y, b); c.drawString(200, y, t)
    if f: c.drawString(400, y, f)
    c.drawRightString(540, y, v); y -= 13
c.drawString(200, y, "SUB TOTAL"); c.drawRightString(540, y, "10.40"); c.save()

# 4. a printer's page: every row one string in Courier, amounts with no sign, a balance only at the end of each day
c = new("printed"); c.setFont("Courier", 9); y = H - 60
for row in ("HARBOUR SAVINGS BANK                                            STATEMENT AS AT 31-DEC-2026", "", " DATE      PARTICULARS                              AMOUNT            BALANCE", " -----------------------------------------------------------------------------",
  "           BALANCE B/F                                              2,000.00", " 02-DEC    CASH DEPOSIT MACHINE                     500.00", " 02-DEC    ATM KLCC                                 120.00          2,380.00", " 09-DEC    DUITNOW TO R INVENTED                     80.00          2,300.00", " 15-DEC    DIVIDEND                                 210.55",
  " 15-DEC    BILL WATER                                33.05", " 15-DEC    BILL POWER                               145.20          2,332.30", "           BALANCE C/F                                              2,332.30"): c.drawString(30, y, row); y -= 12
c.save()

# 5. two accounts in one file
c = new("two-accounts"); c.setFont("Helvetica", 9); c.drawString(40, H - 50, "Consolidated statement, 1 Dec 2026 to 31 Dec 2026"); y = H - 80
for head, op, rows in (("CURRENT ACCOUNT 7001 2233 4455", 100000, (("03 Dec 2026", "CAFE BIRU", -1500), ("09 Dec 2026", "CLIENT PAYMENT", 80000))), ("SAVINGS ACCOUNT 7001 9988 7766", 900000, (("15 Dec 2026", "INTEREST", 1500), ("20 Dec 2026", "TO CURRENT", -50000), ("30 Dec 2026", "BONUS INTEREST", 250)))):
    c.drawString(40, y, head); y -= 16; c.drawString(40, y, "Date"); c.drawString(120, y, "Details"); c.drawRightString(360, y, "Withdrawal"); c.drawRightString(450, y, "Deposit"); c.drawRightString(550, y, "Balance"); y -= 13
    bal = op; c.drawString(120, y, "Opening Balance"); c.drawRightString(550, y, m(bal)); y -= 13
    for d, t, a in rows: bal += a; c.drawString(40, y, d); c.drawString(120, y, t); c.drawRightString(360 if a < 0 else 450, y, m(a)); c.drawRightString(550, y, m(bal)); y -= 13
    c.drawString(120, y, "Closing Balance"); c.drawRightString(550, y, m(bal)); y -= 30
c.save()

# 6. a scan: a picture of a page and no words
from PIL import Image, ImageDraw
im = Image.new("L", (620, 877), 255); d = ImageDraw.Draw(im); d.text((40, 60), "Meridian Bank  01/12/2026  SALARY  9,000.00", fill=0)
from reportlab.lib.utils import ImageReader
c = new("scan"); c.drawImage(ImageReader(im), 0, 0, W, H); c.save()

# 7. no year anywhere, no names over the columns, and no way to tell in from out
c = new("bare"); c.setFont("Helvetica", 10); y = H - 60; c.drawString(40, y, "Pocket wallet history for a quokka"); y -= 30
for d, t, a in (("27 Feb", "Top up", "100.00"), ("29 Feb", "Lunch set", "14.90"), ("04 Mar", "Bus fare", "3.20")): c.drawString(40, y, d); c.drawString(120, y, t); c.drawRightString(400, y, a); y -= 16
c.save()

# 8. words and figures, and none of them a statement
c = new("letter"); c.setFont("Helvetica", 11)
for i, t in enumerate(("Dear Quokka,", "Thank you for writing on 3 December 2026 about the fee of MYR 12.00.", "We have looked at it and will answer within ten working days.", "Yours faithfully,", "Meridian Bank")): c.drawString(60, H - 100 - i * 20, t)
c.save()

# 9. one signed amount column and a balance on every line; under a card's line abroad, what it was in the other money and the fee already in
#    it, each with a figure in the amount column and none in the balance; a summary on a page before, and the closing figure a row below its label
c = new("under"); c.setFont("Helvetica-Bold", 14); c.drawString(46, H - 50, "Savings Account Statement"); c.setFont("Helvetica", 8)
c.drawString(46, H - 64, "From 1 Nov 2026 to 30 Nov 2026"); c.drawString(46, H - 76, "Savings Account No. : 70 1100 2983")
y = H - 100
for x, t, v in ((240, "Opening balance", "500.00"), (300, "Interest", "+0.03"), (390, "Total outgoing", "-285.00"), (470, "Total incoming", "+90.00"), (549, "Closing balance", "305.03")): c.drawRightString(x, y, t); c.drawRightString(x, y - 22, v)
c.drawString(46, y - 14, "Main Savings"); c.showPage(); c.setFont("Helvetica", 8)
y = H - 110; c.drawString(46, y, "Date"); c.drawString(123, y, "Description"); c.drawRightString(472, y, "Amount"); c.drawRightString(549, y, "Balance"); y -= 24
bal = 50000; c.drawString(46, y, "1 Nov 2026"); c.drawString(123, y, "Opening balance"); c.drawRightString(549, y, m(bal)); y -= 26
for d, t, a, sub in (("1 Nov 2026", "Daily interest payout", 3, None), ("3 Nov 2026", "KEDAI RIA 001", -2500, None), ("5 Nov 2026", "QUOKKA CLOUD", -1820, ("4.40", "0.35")),
                     ("7 Nov 2026", "From NURUL INVENTED", 9000, None), ("15 Nov 2026", "QUOKKA HOSTING", -21075, ("50.25", "4.10")), ("30 Nov 2026", "QUOKKA CLOUD", -3105, ("7.30", "0.60"))):
    bal += a; c.drawString(46, y, d); c.drawString(123, y, t); c.drawRightString(472, y, ("+" if a > 0 else "-") + m(a)); c.drawRightString(549, y, m(bal)); y -= 11
    c.drawString(123, y, "Card ..0000" if sub else "Transfer")
    if sub: c.drawRightString(472, y, "USD " + sub[0]); y -= 13; c.drawString(123, y, "Ref. ID: 2611INVENTED | Transaction date: " + d); c.drawRightString(472, y, "Fee MYR " + sub[1])
    y -= 30
c.drawRightString(461, y + 8, "Closing balance (MYR)"); c.drawRightString(549, y + 3, m(bal)); c.save()

# 10. a card whose lines have no year, and whose page names two that are other matters': since when he is a member, and the card's last month
c = new("member"); c.setFont("Helvetica-Bold", 14); c.drawString(40, H - 50, "Atlas Invented Card"); c.setFont("Helvetica", 9)
c.drawString(40, H - 66, "MEMBER SINCE MARCH 2019"); c.drawString(300, H - 66, "CARD VALID THRU DEC 2029"); y = H - 100
c.drawString(40, y, "Date"); c.drawString(120, y, "Description"); c.drawRightString(400, y, "Amount (RM)"); y -= 16; c.drawString(120, y, "Previous balance"); c.drawRightString(400, y, "50.00"); y -= 16
for d, t, a in (("05 JAN", "GROCER ALPHA", "12.00"), ("09 JAN", "PAYMENT RECEIVED", "50.00 CR"), ("14 JAN", "KEDAI RIA 001", "30.50")): c.drawString(40, y, d); c.drawString(120, y, t); c.drawRightString(400, y, a); y -= 16
c.drawString(120, y, "New balance"); c.drawRightString(400, y, "42.50"); c.save()
