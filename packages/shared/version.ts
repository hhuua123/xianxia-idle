import pkg from './package.json';

/** 共享库版本号（apps 首页与 /health 健康检查展示，验证 Monorepo 引用链路） */
export const SHARED_VERSION: string = pkg.version;
