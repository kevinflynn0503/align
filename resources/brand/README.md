# Align Logo 方案

状态：用户已选择 01 A 字标志，2026-09-14。官网、工作台和应用图标采用同一图稿。

![已选择的 Align 标志](selected/align-mark.png)

用户要求通过生图探索方案。当前对照图包含三种方向：01 简洁 A 字、02 连接的卡片、03 汇聚的路径；下方同时展示应用图标和单色缩略图。

![Logo 方向对照](concepts/align-logo-directions.png)

候选由内置 image_gen 生成；首轮图像的暗底和发光降低可读性，随后使用生图编辑统一为浅底对照。图片是候选设计，不代表产品能力或已经采用的品牌。提示词记录见 [生成记录](concepts/prompts.json)。

原始选择图和透明提取图保存在 `selected/`，来源和摘要见 [生成来源](selected/ORIGIN.json)，提取用的完整提示词见 [生图提示词](selected/prompt.txt)。两笔图形与紫/深蓝配色保留；深色界面和应用图标以浅色底承载。

通过 `pnpm --filter @align/desktop icons:generate` 生成 PNG、ICO、ICNS 与网页图标，`icons:check` 校验一致性。官网和工作台使用裁切留白后的同源透明图；生成流程只调整导出框和尺寸，不重画图案。
