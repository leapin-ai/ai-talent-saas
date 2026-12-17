/**
 * /tenant 索引路由占位：实际跳转由 Layout 按「当前模块 → 有权限的第一页」完成。
 * 保留该路由节点，便于标题与 AppChildrenRouter index 配置不变。
 */
const TenantHomeRedirect = () => null;

export default TenantHomeRedirect;
