import { createRootRoute, createRoute, createRouter, Navigate, Outlet, redirect } from '@tanstack/react-router'
import { useAuth } from '@/auth/AuthProvider'
import { LoginPage } from '@/auth/LoginPage'
import { AppShell } from '@/layout/AppShell'
import { CustomerDetailPage } from '@/routes/customers/detail'
import { CustomersPage } from '@/routes/customers/index'
import { NewCustomerPage } from '@/routes/customers/new'
import { validateCustomersSearch } from '@/routes/customers/search'
import { DashboardPage } from '@/routes/dashboard'
import { ProductDetailPage } from '@/routes/inventory/detail'
import { InventoryPage } from '@/routes/inventory/index'
import { NewProductPage } from '@/routes/inventory/new'
import { AdjustmentDetailPage } from '@/routes/inventory/adjustments/detail'
import { NewAdjustmentPage } from '@/routes/inventory/adjustments/editor'
import { validateProductSearch } from '@/routes/inventory/productSearch'
import { StockReportPage } from '@/routes/inventory/stockReport'
import { validateStockReportSearch } from '@/routes/inventory/stockReportSearch'
import { AdjustmentListPage } from '@/routes/inventory/adjustments/index'
import { validateAdjustmentSearch } from '@/routes/inventory/adjustments/search'
import { OpeningStockDetailPage } from '@/routes/inventory/opening/detail'
import { NewOpeningStockPage } from '@/routes/inventory/opening/editor'
import { OpeningStockListPage } from '@/routes/inventory/opening/index'
import { validateOpeningSearch } from '@/routes/inventory/opening/search'
import { validateSerialsSearch } from '@/routes/inventory/serialSearch'
import { SerialLookupPage } from '@/routes/inventory/serials'
import { BrandsPage } from '@/routes/masters/brands'
import { CategoriesPage } from '@/routes/masters/categories'
import { HsnPage } from '@/routes/masters/hsn'
import { HsnDetailPage } from '@/routes/masters/hsnDetail'
import { validateHsnSearch } from '@/routes/masters/search'
import { CashPage } from '@/routes/accounts/cash'
import { validateCashSearch } from '@/routes/accounts/cashSearch'
import { GstPage } from '@/routes/accounts/gst'
import { validateGstSearch } from '@/routes/accounts/gstSearch'
import { BusinessSummaryPage } from '@/routes/accounts/summary'
import { JournalsPage } from '@/routes/accounts/journals/index'
import { validateJournalsSearch } from '@/routes/accounts/journals/search'
import { PurchasesPage } from '@/routes/purchases/index'
import { ReviewInvoice } from '@/routes/purchases/review'
import { validatePurchasesSearch } from '@/routes/purchases/search'
import { UploadPage } from '@/routes/purchases/upload'
import { InvoiceEditorPage } from '@/routes/sales/invoices/editor'
import { InvoiceDetailPage } from '@/routes/sales/invoices/detail'
import { DebitNoteDetailPage } from '@/routes/purchases/debit-notes/detail'
import { NewDebitNotePage } from '@/routes/purchases/debit-notes/editor'
import { DebitNoteListPage } from '@/routes/purchases/debit-notes/index'
import { validateDebitNoteSearch } from '@/routes/purchases/debit-notes/search'
import { CreditNoteDetailPage } from '@/routes/sales/credit-notes/detail'
import { NewCreditNotePage } from '@/routes/sales/credit-notes/editor'
import { CreditNoteListPage } from '@/routes/sales/credit-notes/index'
import { validateCreditNoteSearch } from '@/routes/sales/credit-notes/search'
import { InvoicesPage } from '@/routes/sales/invoices/index'
import { validateSummarySearch, validateTabSearch } from '@/routes/accounts/summarySearch'
import { PayablesPage } from '@/routes/purchases/payables'
import { ReceivablesPage } from '@/routes/sales/receivables'
import { VendorPaymentDetailPage } from '@/routes/purchases/payments/detail'
import { VendorPaymentsPage } from '@/routes/purchases/payments/index'
import { validateVendorPaymentsSearch } from '@/routes/purchases/payments/search'
import { PaymentDetailPage } from '@/routes/sales/payments/detail'
import { PaymentsPage } from '@/routes/sales/payments/index'
import { validatePaymentsSearch } from '@/routes/sales/payments/search'
import { validateInvoicesSearch } from '@/routes/sales/invoices/search'
import { SalesOrderDetailPage } from '@/routes/sales/orders/detail'
import { NewOrderPage } from '@/routes/sales/orders/editor'
import { OrdersPage } from '@/routes/sales/orders/index'
import { validateOrdersSearch } from '@/routes/sales/orders/search'
import { QuotationDetailPage } from '@/routes/sales/quotations/detail'
import { NewQuotationPage } from '@/routes/sales/quotations/editor'
import { QuotationsPage } from '@/routes/sales/quotations/index'
import { validateQuotationsSearch } from '@/routes/sales/quotations/search'
import { BankAccountsPage } from '@/routes/settings/bankAccounts'
import { CompanyPage } from '@/routes/settings/company'
import { RoleDetailPage } from '@/routes/roles/detail'
import { RolesPage } from '@/routes/roles/index'
import { UsersPage } from '@/routes/users'
import { VendorDetailPage } from '@/routes/vendors/detail'
import { VendorsPage } from '@/routes/vendors/index'

const root = createRootRoute({ component: Outlet, notFoundComponent: () => <Navigate to="/" /> })

function LoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return null
  return user ? <Navigate to="/" /> : <LoginPage />
}

function Protected() {
  const { user, loading } = useAuth()
  if (loading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>
  if (!user) return <Navigate to="/login" />
  return <AppShell />
}

const login = createRoute({ getParentRoute: () => root, path: '/login', component: LoginRoute })
const shell = createRoute({ getParentRoute: () => root, id: 'shell', component: Protected })
const index = createRoute({ getParentRoute: () => shell, path: '/', component: DashboardPage })
const users = createRoute({ getParentRoute: () => shell, path: '/users', component: UsersPage })
const roles = createRoute({ getParentRoute: () => shell, path: '/roles', component: RolesPage })
const roleDetail = createRoute({
  getParentRoute: () => shell,
  path: '/roles/$id',
  component: function RoleDetailRoute() {
    const { id } = roleDetail.useParams()
    return <RoleDetailPage key={id} id={id} />
  },
})
const purchases = createRoute({
  getParentRoute: () => shell,
  path: '/purchases',
  component: PurchasesPage,
  validateSearch: validatePurchasesSearch,
})
const customers = createRoute({
  getParentRoute: () => shell,
  path: '/customers',
  component: CustomersPage,
  validateSearch: validateCustomersSearch,
})
const customerNew = createRoute({ getParentRoute: () => shell, path: '/customers/new', component: NewCustomerPage })
const customerDetail = createRoute({
  getParentRoute: () => shell,
  path: '/customers/$id',
  validateSearch: validateTabSearch,
  component: function CustomerDetailRoute() {
    const { id } = customerDetail.useParams()
    const { tab } = customerDetail.useSearch()
    return <CustomerDetailPage key={id} id={id} initialTab={tab} />
  },
})
const vendors = createRoute({ getParentRoute: () => shell, path: '/vendors', component: VendorsPage })
const vendorDetail = createRoute({
  getParentRoute: () => shell,
  path: '/vendors/$id',
  validateSearch: validateTabSearch,
  component: function VendorDetailRoute() {
    const { id } = vendorDetail.useParams()
    const { tab } = vendorDetail.useSearch()
    return <VendorDetailPage key={id} id={id} initialTab={tab} />
  },
})
const inventory = createRoute({
  getParentRoute: () => shell,
  path: '/inventory',
  // Optional ?brand= / ?category= pre-select Inventory's filters (linked from Masters → Brands and Categories).
  validateSearch: (s: Record<string, unknown>): { brand?: string; category?: string } => ({
    ...(typeof s.brand === 'string' && s.brand ? { brand: s.brand } : {}),
    ...(typeof s.category === 'string' && s.category ? { category: s.category } : {}),
  }),
  component: InventoryPage,
})
const productNew = createRoute({ getParentRoute: () => shell, path: '/inventory/new', component: NewProductPage })
const openingStock = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/opening-stock',
  component: OpeningStockListPage,
  validateSearch: validateOpeningSearch,
})
const openingStockNew = createRoute({ getParentRoute: () => shell, path: '/inventory/opening-stock/new', component: NewOpeningStockPage })
const openingStockDetail = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/opening-stock/$id',
  component: function OpeningStockDetailRoute() {
    const { id } = openingStockDetail.useParams()
    return <OpeningStockDetailPage key={id} id={id} />
  },
})
const adjustments = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/adjustments',
  component: AdjustmentListPage,
  validateSearch: validateAdjustmentSearch,
})
const adjustmentNew = createRoute({ getParentRoute: () => shell, path: '/inventory/adjustments/new', component: NewAdjustmentPage })
const adjustmentDetail = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/adjustments/$id',
  component: function AdjustmentDetailRoute() {
    const { id } = adjustmentDetail.useParams()
    return <AdjustmentDetailPage key={id} id={id} />
  },
})
const creditNotes = createRoute({ getParentRoute: () => shell, path: '/sales/credit-notes', component: CreditNoteListPage, validateSearch: validateCreditNoteSearch })
const creditNoteNew = createRoute({ getParentRoute: () => shell, path: '/sales/credit-notes/new', component: NewCreditNotePage, validateSearch: (s: Record<string, unknown>) => (typeof s.invoice === 'string' ? { invoice: s.invoice } : {}) })
const creditNoteDetail = createRoute({
  getParentRoute: () => shell,
  path: '/sales/credit-notes/$id',
  component: function CreditNoteDetailRoute() {
    const { id } = creditNoteDetail.useParams()
    return <CreditNoteDetailPage key={id} id={id} />
  },
})
const debitNotes = createRoute({ getParentRoute: () => shell, path: '/purchases/debit-notes', component: DebitNoteListPage, validateSearch: validateDebitNoteSearch })
const debitNoteNew = createRoute({ getParentRoute: () => shell, path: '/purchases/debit-notes/new', component: NewDebitNotePage, validateSearch: (s: Record<string, unknown>) => (typeof s.bill === 'string' ? { bill: s.bill } : {}) })
const debitNoteDetail = createRoute({
  getParentRoute: () => shell,
  path: '/purchases/debit-notes/$id',
  component: function DebitNoteDetailRoute() {
    const { id } = debitNoteDetail.useParams()
    return <DebitNoteDetailPage key={id} id={id} />
  },
})
const stockReport = createRoute({ getParentRoute: () => shell, path: '/inventory/stock-report', component: StockReportPage, validateSearch: validateStockReportSearch })
const serialLookup = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/serials',
  component: SerialLookupPage,
  validateSearch: validateSerialsSearch,
})
const productDetail = createRoute({
  getParentRoute: () => shell,
  path: '/inventory/$id',
  validateSearch: validateProductSearch,
  component: function ProductDetailRoute() {
    const { id } = productDetail.useParams()
    return <ProductDetailPage key={id} id={id} />
  },
})
const brands = createRoute({ getParentRoute: () => shell, path: '/masters/brands', component: BrandsPage })
const categories = createRoute({ getParentRoute: () => shell, path: '/masters/categories', component: CategoriesPage })
const hsn = createRoute({
  getParentRoute: () => shell,
  path: '/masters/hsn',
  component: HsnPage,
  validateSearch: validateHsnSearch,
})
const hsnDetail = createRoute({
  getParentRoute: () => shell,
  path: '/masters/hsn/$id',
  component: function HsnDetailRoute() {
    const { id } = hsnDetail.useParams()
    return <HsnDetailPage key={id} id={id} />
  },
})
const stockRedirect = createRoute({
  getParentRoute: () => root,
  path: '/stock',
  beforeLoad: () => {
    throw redirect({ to: '/inventory' })
  },
})
const purchaseUpload = createRoute({ getParentRoute: () => shell, path: '/purchases/upload', component: UploadPage })
const purchaseReview = createRoute({
  getParentRoute: () => shell,
  path: '/purchases/$id',
  component: function PurchaseReviewRoute() {
    const { id } = purchaseReview.useParams()
    return <ReviewInvoice key={id} id={id} />
  },
})
const quotations = createRoute({
  getParentRoute: () => shell,
  path: '/sales/quotations',
  component: QuotationsPage,
  validateSearch: validateQuotationsSearch,
})
const quotationNew = createRoute({ getParentRoute: () => shell, path: '/sales/quotations/new', component: NewQuotationPage })
const quotationDetail = createRoute({
  getParentRoute: () => shell,
  path: '/sales/quotations/$id',
  component: function QuotationDetailRoute() {
    const { id } = quotationDetail.useParams()
    return <QuotationDetailPage key={id} id={id} />
  },
})
const orders = createRoute({ getParentRoute: () => shell, path: '/sales/orders', component: OrdersPage, validateSearch: validateOrdersSearch })
const orderNew = createRoute({ getParentRoute: () => shell, path: '/sales/orders/new', component: NewOrderPage })
const orderDetail = createRoute({
  getParentRoute: () => shell,
  path: '/sales/orders/$id',
  component: function OrderDetailRoute() {
    const { id } = orderDetail.useParams()
    return <SalesOrderDetailPage key={id} id={id} />
  },
})
const invoices = createRoute({ getParentRoute: () => shell, path: '/sales/invoices', component: InvoicesPage, validateSearch: validateInvoicesSearch })
const invoiceNew = createRoute({
  getParentRoute: () => shell,
  path: '/sales/invoices/new',
  component: function InvoiceNewRoute() {
    const { order } = invoiceNew.useSearch()
    return <InvoiceEditorPage key={order} orderId={order} />
  },
  validateSearch: (raw: Record<string, unknown>): { order?: string } => (typeof raw.order === 'string' && raw.order ? { order: raw.order } : {}),
})
const invoiceEdit = createRoute({
  getParentRoute: () => shell,
  path: '/sales/invoices/$id/edit',
  component: function InvoiceEditRoute() {
    const { id } = invoiceEdit.useParams()
    return <InvoiceEditorPage key={id} invoiceId={id} />
  },
})
const invoiceDetail = createRoute({
  getParentRoute: () => shell,
  path: '/sales/invoices/$id',
  component: function InvoiceDetailRoute() {
    const { id } = invoiceDetail.useParams()
    return <InvoiceDetailPage key={id} id={id} />
  },
})
const accountsSummary = createRoute({ getParentRoute: () => shell, path: '/accounts/summary', component: BusinessSummaryPage })
const accountsCash = createRoute({ getParentRoute: () => shell, path: '/accounts/cash', component: CashPage, validateSearch: validateCashSearch })
const accountsGst = createRoute({ getParentRoute: () => shell, path: '/accounts/gst', component: GstPage, validateSearch: validateGstSearch })
const journals = createRoute({ getParentRoute: () => shell, path: '/accounts/journals', component: JournalsPage, validateSearch: validateJournalsSearch })
const payments = createRoute({ getParentRoute: () => shell, path: '/sales/payments', component: PaymentsPage, validateSearch: validatePaymentsSearch })
const paymentDetail = createRoute({
  getParentRoute: () => shell,
  path: '/sales/payments/$id',
  component: function PaymentDetailRoute() {
    const { id } = paymentDetail.useParams()
    return <PaymentDetailPage key={id} id={id} />
  },
})
const vendorPayments = createRoute({ getParentRoute: () => shell, path: '/purchases/payments', component: VendorPaymentsPage, validateSearch: validateVendorPaymentsSearch })
const payables = createRoute({ getParentRoute: () => shell, path: '/purchases/payables', component: PayablesPage, validateSearch: validateSummarySearch })
const receivables = createRoute({ getParentRoute: () => shell, path: '/sales/receivables', component: ReceivablesPage, validateSearch: validateSummarySearch })
const vendorPaymentDetail = createRoute({
  getParentRoute: () => shell,
  path: '/purchases/payments/$id',
  component: function VendorPaymentDetailRoute() {
    const { id } = vendorPaymentDetail.useParams()
    return <VendorPaymentDetailPage key={id} id={id} />
  },
})
const companyProfile = createRoute({ getParentRoute: () => shell, path: '/settings/company', component: CompanyPage })
const bankAccounts = createRoute({ getParentRoute: () => shell, path: '/settings/bank-accounts', component: BankAccountsPage })
const fallback = createRoute({
  getParentRoute: () => root,
  path: '$',
  beforeLoad: () => {
    throw redirect({ to: '/' })
  },
})

const routeTree = root.addChildren([login, shell.addChildren([index, users, roles, roleDetail, customers, customerNew, customerDetail, purchases, vendors, vendorDetail, inventory, productNew, openingStock, openingStockNew, openingStockDetail, adjustments, adjustmentNew, adjustmentDetail, stockReport, serialLookup, productDetail, purchaseUpload, purchaseReview, brands, categories, hsn, hsnDetail, quotations, quotationNew, quotationDetail, orders, orderNew, orderDetail, invoices, invoiceNew, invoiceEdit, invoiceDetail, creditNotes, creditNoteNew, creditNoteDetail, debitNotes, debitNoteNew, debitNoteDetail, payments, paymentDetail, vendorPayments, vendorPaymentDetail, payables, receivables, accountsSummary, accountsGst, accountsCash, journals, companyProfile, bankAccounts]), stockRedirect, fallback])
export const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
