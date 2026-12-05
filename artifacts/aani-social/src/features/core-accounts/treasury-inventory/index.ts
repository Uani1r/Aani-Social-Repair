/**
 * وحدة شاشة الجرد المالي (مرجع للقراءة فقط، للمؤسس المالي).
 *
 * لا تُصدّر أي محتوى تقرير ولا دالة تنفّذ عملية مالية أو تقرأ جداول المال
 * الحقيقي أو Sandbox: المحتوى في مصدر خاص وحده، والحارس خادمي عبر الصلاحية
 * القائمة core.founder.financial.read، والجلب عبر دالة Edge `financial-inventory`.
 */

export { default as FinancialInventoryPage } from './components/FinancialInventoryPage';
export { default as InventoryReport } from './components/InventoryReport';
export { parseFinancialInventory } from './reportModel';
export type { FinancialInventory, InventoryBlock, InventorySection } from './reportModel';
export {
  FINANCIAL_INVENTORY_FUNCTION,
  fetchPrivateFinancialInventory,
} from './services/privateReport';
export type { PrivateFinancialInventoryResult } from './services/privateReport';
export {
  FINANCIAL_INVENTORY_PERMISSION,
  coreRoleLabel,
  decideFinancialInventoryAccess,
} from './access';
export type {
  FinancialInventoryAccess,
  FinancialInventoryAccessInput,
} from './access';
