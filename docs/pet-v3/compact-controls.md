# 灵兽交互收拢与一屏布局

2026-12-09，基线 `db737d9`。依据用户本轮五项反馈及后续“一屏显示、潜能圈素材、移除提示栏”要求。

## 最终行为

- 移除底部收服/物资日供/旧物兑换入口和皇级共契总览，移除培养顶部提示栏。灵兽袋空位继续收服，无宠时也显示空位。
- 右侧仅修炼、洗练。修炼使用境界圆印、分期进度与单阶按钮，不再提供修炼至瓶颈。
- 头像卡新增吸纳、潜能、进阶入口。吸纳弹窗选择同类灵血，每次吸纳一滴；异种不可选。合成仅在纳戒精血详情中操作。进阶原有条件、保资质丹与确认流程保留。
- 洗练只显示一份现有资源和三个操作按钮；按用户后续要求，单次点击直接洗练，十次和自动洗练保留费用确认。十次最多十次，自动洗练连续到任一未锁资质出金或资源不足，按实际次数扣费。100次保底使一次自动操作天然不超过100次，无客户端随机、后台循环或额外保底计数。
- 潜能弹窗仅展示已激活项目；无资格显示“未激活潜能”。用户明确选择“只一起提升当前已激活的潜能”：各项按自己的当前档位分别加一、合计费用一次扣除；满7档跳过，未激活项目不变，无存档迁移或强行抹平旧档位。
- 桌面中间与洗练默认内容压缩到一屏；长战斗说明及11项完整属性放进原生弹窗。手机切换页签在DOM更新后定位培养区，保留滚动兜底。
- 头像按最高当前资格显示王/皇/帝潜能圈；未激活无圈，资格丢失自动降级/消失，恢复资格自动显示。图像不拦截点击，出战章显示在圈上方。

## 素材

使用内置 `imagegen`（非CLI）分别生成三张透明光圈，原稿留在默认生成目录。项目中交付为384×384 RGBA PNG装饰插画，中心及角落 alpha=0，83/161/120KiB，按约180px使用；为保持细节采用装饰插画级体积（小图标30KB规范不作为这三张头像装饰的目标）。仅做sips导出尺寸适配，保留透明通道。

- [王级光圈](../../apps/web/public/assets/pets/v3/aura-king.png)
- [皇级光圈](../../apps/web/public/assets/pets/v3/aura-emperor.png)
- [帝级光圈](../../apps/web/public/assets/pets/v3/aura-imperial.png)

生成提示词（每张使用共同提示词 + 对应变体）：

```text
Use case: stylized-concept. Asset type: transparent PNG game portrait aura frame, square canvas. Create ONE elegant circular Xianxia potential aura ring, centered perfect frontal circle, empty transparent circular interior at least 72% of total width, outer ring fits 90% of canvas with generous transparent safe margins. Delicate hand-painted etched jade/antique metal filigree and floating ink-watercolor wisps confined to the narrow annulus. This is an overlay framing an animal portrait, so absolutely NOTHING in the center. Modern minimalist Chinese ink-wash (Guofeng) editorial illustration, serene Xianxia cultivation atmosphere, subtle muted jade green (#2E7D6B) and antique gold (#B58938) energy accents, crisp delicate linework, flat-meets-watercolor minimal shading, clean composition. Transparent backdrop and transparent center required (no white disk, no checkerboard pattern baked in). Strictly NO text, NO characters, NO calligraphy, NO labels, NO animal, NO person, NO logo, NO watermark, no rectangular UI border. Sophisticated delicate game art, beautifully detailed but legible at 180px.

KING tier: restrained pale celadon-jade ring with subtle antique-gold veins, four small symmetric cloud-scroll accents, a few quiet jade motes. Slim, refined and calm.

EMPEROR tier: richer antique-gold ring threaded with celadon jade, six graceful ruyi-cloud flourishes, small restrained cinnabar jewel at the bottom, a subtle warm golden halo. More ornate than king, but airy, slender and tasteful.

IMPERIAL tier, highest rank: majestic luminous antique-gold and ivory-jade ring, refined curling cloud filigree, subtle warm cinnabar enamel accents and a small symmetrical lotus crown at top. An elegant celestial coronation aura, most prestigious but still slender, not bulky, not neon.
```

## 验证范围

证据保存在 [compact-controls-evidence](./compact-controls-evidence/)。日常入口仍为 http://localhost:5190；自动化只使用隔离5199端口和独立测试存档，未清空或替换日常存档。其它未提交改动不纳入本次交付。

执行结果：

- 全项目类型检查通过；后续仅UI调整后Web类型检查再次通过。
- 灵兽核心及集成测试52/52；新增原子潜能提升、旧档不同档位、休眠/满档、随机种子、自动洗练超过十次、资源不足及手动解锁原金再次出金等边界。
- Web单元测试275/275；Server71/71；Web构建通过（已有大包提示）。
- 最终浏览器13/13：375px/1280px完整流程、纳戒合成、血脉与潜能弹窗、旧档迁入、空袋收服入口、自动出金保存、1280×800及1440×900中间/洗练无滚动溢出、资源不足/全锁提示、0/5/8/11金光圈与真实图像加载。手机断言标题/保底/自动按钮完整处于视区，属性弹窗打开时标题可见。
- 共享全库此前本轮运行1338/1345，7项为既有expeditionBalance失败（与上一轮基线一致），未改写这些测试或无关经济代码；随后新增一项灵兽边界测试已纳入上述52/52。
- 固定5190游戏及三张光圈素材HTTP200。日常服务持续运行，无远端发布。

独立审核 `/root/pet_contract_review`：业务与首轮交互调整 PASS；追加一屏布局、引导移除、潜能圈及弹窗初始焦点复审 PASS。审核者独立运行52项规则测试及7项展示测试，查看实际375/1280截图并核对最终13项浏览器结果。规则展开和长说明允许滚动，不使用裁切隐藏内容来满足一屏。
