# POS vs Accounting Reconciliation (Odoo)

Browser tool that compares an Odoo **POS orders** export with an **account.move journal entries** export and shows:

- unreconciled variance (POS paid sales minus receipts posted per session),
- unpaid `New` orders that block session closing,
- POS sales by payment method (cash, mobile money, card, split),
- exceptions with a recommended action (cross-terminal orders, duplicate order numbers, cashier on several terminals, low cost-of-sales ratio, cancelled orders).

## Use
1. Open `index.html` (or the GitHub Pages link) and choose both `.xlsx` files.
2. Click **Run audit**, then **Download Excel report**.

## Privacy
Files are read locally in your browser. **Do not commit real sales or journal exports to a public repository.** Keep exports out of the repo (a `data/` folder is git-ignored by default).

## Rules used
- Stock Journal / Inventory Valuation lines are cost of sales, not revenue.
- Receipt entries whose Particulars contain the session name (e.g. `POS/00035`) are matched to that session.
- Lines containing "Écart" are treated as cash differences and shown separately.
