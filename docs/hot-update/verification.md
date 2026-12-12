# 桌面热更新 V1 验收记录

2026-12-12，codex/desktop-hot-update 相对 main 0b49569 的本地工作区。仅验收 HU1–HU5 的本地代码、构建及演练，不覆盖 Phase 4 全部部署、移动商店、支付或线上运营。

| 检查 | 结果 |
| --- | --- |
| pnpm typecheck | 共享包、服务端、Web 与浏览器用例通过 |
| pnpm test:hot | Node 发布工具 2 项、Rust 更新器 5 项通过。覆盖错签、错通道、非法路径、有效期、损坏对象、回退和手动重试 |
| pnpm test:hot:mac | 独立 Mac 调试程序通过。0.2.0 到 0.2.1 增量对象共 2,526,107 字节，0.2.1 在进程内重载到 0.2.2，0.2.3 故意启动失败后恢复到 0.2.2 并再次检查 |
| pnpm build:mac:updatable | 使用测试公钥、无效测试域名和 ad hoc 签名验证 .app 和 arm64 .dmg。通过 codesign 完整性检查与 hdiutil verify。没有生成对外分发凭证 |
| pnpm hot:pack 0.2.1 | 一次真实构建的完整清单共 1,116 个文件，签名包使用临时目录，未上传 |
| Web 与服务端 | 分包测试分别 213、92 项通过，两个生产构建均通过 |
| Playwright | Chrome 隔离测试账号，hotUpdate 和 accountFlow 共 6 项通过，375×812 与 1280×800 更新入口、重载和复登通过。浏览器模拟桌面命令，Mac 测试另行验证真实命令 |
| Rust 与配置 | cargo clippy --all-targets -- -D warnings、docker-compose config --quiet、git diff --check 通过 |
| 共享包全量 | 1,425 项通过，7 项失败。tests/expeditionBalance.test.ts 的既有历练收益断言，在 0b49569 独立导出上也有相同 7 项失败。pnpm test 在此停止，故另跑前后端完整套件 |
| 独立复审 | 提前退出后手动重试、异版规则双方拒绝、旧队列隔离与重新核对已复审通过 |

正式上线仍需验证实际域名 TLS、Nginx 与 CDN 路由、正式密钥托管、Developer ID 签名与公证、真实云存档的回执和数据迁移。此机未运行 Docker 守护进程，未启动部署容器。未合并、未发布。
