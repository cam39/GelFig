# GelFig

> Pure client-side Western Blot cropping, panel layout, editable PSD/SVG/PPTX export, densitometry, Nature-style Source Data, local WB Archive, and BCA Protein Quantification workbench.
>
> 面向科研人员的纯本地 Western Blot 组图排版、分层导出、灰度定量、BCA 配样与 Source Data 工作台。所有原始 TIFF 图像仅在浏览器本机内存中只读处理，**不上传任何服务器**。

## 快速开始

- **在线使用**：直接打开 **GelFig 在线版**（https://cam39.github.io/GelFig/，零安装、纯静态）。
- **本地离线使用**：下载仓库后，双击 `启动GelFig.command`（macOS）或用桌面 Chrome / Edge 直接打开 `index.html`（或 `GelFig.html`）即可使用。
- **推荐命名格式**：`日期 细胞系 分组 蛋白名 曝光时间.tif`，对照图末尾加 `MERGE`，例如：
  - `20260501 HEK293T input GAPDH 1s.tif` + `20260501 HEK293T input GAPDH 1s MERGE.tif`
  - `20260501 HEK293T IP Flag 5s.tif` + `20260501 HEK293T IP Flag 5s MERGE.tif`

## 核心功能（v1.0.4）

1. **原图库与整组「废图」管理（Step 1）**
   - 支持单文件夹或多子文件夹（自动按子文件夹建立多 Panel）批量拖入；同目录含 `.gel.json` 时自动无损恢复工程。
   - 点击任意蛋白卡片右上角 **「设为废图」** 可将整组移入 `废图` 标签页，自动排除在「全部 / 未作图 / 已作图」与进度统计之外，随时可单组恢复或全部恢复。

2. **双图裁剪（Step 2）**
   - 左右并排宽屏膜区视图，自动识别膜边界、排除 Marker 并按主条带/膜边界调平；`样品泳道`（不含 Marker）按整套 Panel 一次锁定，优先依据内参测定，也可在右侧手动指定「本次实验内参」立即重算。
   - **混合调平交互**：`① 调平` 同时支持**点按拉线**与**点两下**两种操作，调平虚线仅在调平模式下显示，进入框选后自动隐藏。
   - **手动 Marker 禁选区**：拖拽时提供实时橙色虚线预览与像素范围提示，松手自动切回框选模式（也可按 `Esc` 退出）。
   - 右侧功能区支持手风琴折叠/展开与一键「全收起 / 全展开」，亮度与对比度区（`⑥ 显示亮度与对比度（可选）`）位于最后一项。

3. **组图排版与全元素编辑（Step 3）**
   - 内置 Nature / Cell / Science 期刊预设与 `Cell (Cell Press)` 等顶刊色板；支持双击任意元素（条带、分组名、蛋白名、标题、表头、kDa）就地编辑并全局同步。
   - **组内分子量降序**：支持手填理论分子量，未填写时自动依据已标定的实测 Marker 刻度进行对数线性推算排序。
   - **泳道表头 Excel 体验**：输入行名后按 `Tab` 自动跳过样式选项与删除按钮，直接跳到 `Lane 1` 连续填格；支持单格「本格无线」、Excel 多列粘贴、`*斜体*`、`^{上标}`、`_{下标}`、同值同色与批量添加前缀防重复提示（已带 `α-` / `anti-` / `IB:` 时自动跳过并提醒）。

4. **来源核对（Step 4）与灰度定量（Step 5）**
   - 来源核对展示拉平后的水平膜区与实测 kDa；导出的 Nature Source Data PDF 与组会简报 PDF 均无软件页脚水印。
   - 灰度定量按组图顺序分组展示蛋白标签（如 `IP: Flag / V5`、`Input: GAPDH / Flag`），严格基于原始未调灰度值计算去背 IntDen，支持 ImageJ HiLo 风格 **红标过曝** 高亮与横向「上样量调齐计算器」。

5. **BCA 蛋白定量与独立记录库**
   - 独立多记录库（新建、搜索、复制、删除、`.bca.json` 导入导出、20 步撤销/重做），默认适配 Pierce™ 9 点标曲（含线性/二次多项式拟合与 $R^2$ 预警）。
   - 支持「按单孔蛋白量」与「固定终浓度」双模式算配样体系、「测 BCA 预稀释倍数」、自定义快捷体积标签、Excel 多列智能粘贴，并可按需关联绑定至任意 Panel。

6. **智能导出命名、扁平 PSD 与无编组 SVG**
   - 导出弹窗默认使用源文件夹名（单 Panel 不加冗余 `_PanelA`，多 Panel 自动加 `_PanelA/B`），选目录可直接定位原图文件夹。
   - **300 DPI 分层 Photoshop (.psd)** 采用扁平独立平级图层（`条带` 与 `边框` 分离，无多余图层组，防止 PS 默认「自动选择：组」误拖），保留精确字号的可编辑 PS 文字图层。
   - **SVG 导出**移除多余外层编组，Illustrator 打开后即可单独点选图像与边框；同时支持 **PPTX**、**PDF**、**PNG/TIFF**、**ZIP** 与 **`.gel.json`** 工程导出。

7. **实验详情、抗体库、WB 归档库与四合一备份**
   - 「实验详情」弹窗支持模板套用、**一键清空**与**复制格式化文本**（自动跳过空白项，按规整段落输出至剪贴板）。
   - 全站数据保存在浏览器本机存储中，底部「**备份资料库**」可一键打包导出/恢复抗体库 + WB 归档库 + 实验详情模板 + BCA 记录库。

## 本地开发与测试

环境要求：Node.js 22 或 24。

```bash
npm ci
npm test      # 运行 39 项核心几何、视觉、排序、定量与导出回归测试
npm run build # 通过 esbuild 打包生成单文件 index.html
cp index.html GelFig.html
```

## 隐私与安全

- 所有 TIFF 解码、图像处理、裁剪、定量与导出均在用户浏览器本地完成，不会向任何外部服务器上传实验图像或工程数据。
- 导出给投稿与汇报的 PDF / SVG / PSD / PPTX / 图片均不含任何软件水印或页脚标识。

## License

Private / Academic Research Use. (Please add an explicit open-source license file such as MIT if you plan to redistribute publicly.)
