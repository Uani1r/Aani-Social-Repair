/**
 * وحدة شاشة الجرد المالي (مرجع للقراءة فقط، للمؤسس المالي).
 *
 * لا تُصدّر أي دالة تنفّذ عملية مالية أو تقرأ جداول المال الحقيقي أو Sandbox:
 * التقرير نصّي، والحارس خادمي عبر الصلاحية القائمة core.founder.financial.read.
 */

export { default as FinancialInventoryPage } from './components/FinancialInventoryPage';
export { default as InventoryReport } from './components/InventoryReport';
export {
  FINANCIAL_INVENTORY,
  FINANCIAL_INVENTORY_SECTION_COUNT,
} from './report';
export type { FinancialInventory, InventoryBlock, InventorySection } from './report';
export {
  FINANCIAL_INVENTORY_PERMISSION,
  coreRoleLabel,
  decideFinancialInventoryAccess,
} from './access';
export type {
  FinancialInventoryAccess,
  FinancialInventoryAccessInput,
} from './access';
