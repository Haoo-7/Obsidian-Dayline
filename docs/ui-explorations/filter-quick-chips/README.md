# 筛选区「02 胶囊快筛」实现记录

分支：`codex/journal-filter-ui`（基于 Dayline 2.17.1 `origin/master`）。
确认方向：`.oil-ui` 风格探索中的 **02 胶囊快筛**（默认主题 moonstone 基线，不以个人主题 Phycat 为基线）。

## 原型 → 实现对照

| 原型元素 | 项目现成实现 | 做法 |
| --- | --- | --- |
| 配色、边框、圆角、字号 | Obsidian `--background-*` / `--text-*` / `--interactive-accent` | 用现成的（`--f-*` 全部由此派生，不绑主题） |
| 胶囊搜索框 + 放大镜 | 原 `<input type="search">` + `setIcon` | 用现成的 |
| 漏斗按钮 | 原 `this.filterButton` | 用现成的：默认收起胶囊条；点击展开胶囊条时高亮并显示 `aria-expanded="true"`；收起但仍有筛选条件时右上角显示数量角标 |
| 维度胶囊 / 已选胶囊 | `.journal-filter-chip` 与维度入口 | 合一：选中后原位置变为已选胶囊，点主体打开该维度修改，点 `×` 清除该条件 |
| 心情色点 | `MOOD_LEVELS` | 用现成的（选中描边色跟随该档位 `--mood-color`） |
| 日期与下拉 | 原生 `input[type=date]` 与 `select` | 用现成的（自绘 chevron，保证 Obsidian 1.15 下有下拉箭头） |
| 展开/收起与过渡 | 无 | 胶囊条与快捷面板只在漏斗展开时出现（默认收起）；再点漏斗、或在胶囊条内按 `Escape` 收起整条；使用 WAAPI 做过渡：胶囊条展开 170ms、收起 130ms，面板展开/切换高度 150ms、收起 130ms（`prefers-reduced-motion: reduce` 或不支持 `Element.animate` 时即时显隐） |

## 与原型的有意差异

- 胶囊条默认不常驻：进入时间线只有「搜索框 + 漏斗」，点击漏斗才出现胶囊；旧的两列下拉表单、「仅收藏」勾选框、「清除筛选」按钮和面板内「全部条件 ›」已全部删除。
- 已选胶囊主体点击用于**打开该维度修改**（而不是直接删掉），右侧独立 `×` 负责清除，改选「很好 → 较低」不用先删再选。
- 已选维度不再重复显示灰色入口胶囊，同一时刻最多一颗胶囊处于展开高亮。
- 心情选中态描边使用各档心情自身色值（紫/蓝/青/琥珀/珊瑚），原型写死了珊瑚色。
- 深色主题下未选胶囊边框略提一档明度（`--text-normal` 17% 混合），避免深色下轮廓完全融进面板。
- 粗指针（触屏）下控件统一 44px 高、输入框 16px（避免 iOS 聚焦自动缩放）；桌面细指针下搜索框 34px、胶囊 30px。
- 连续点击或切换维度时会取消旧动画并从当前高度接续；关闭期间给容器加 `inert` 防止误触；动画结束后清理内联 `height/overflow/opacity`。

## 截图证据

默认主题（moonstone）为验收基线，`phycat-*` 仅作主题兼容性对照：

| 文件 | 场景 |
| --- | --- |
| `fine-light-default.png` | 细指针 331px 默认主题，初始收起（只有搜索框 + 漏斗） |
| `fine-light-collapsed-filters.png` | 细指针 331px，收起状态但有筛选生效，漏斗右上角数量角标「2」 |
| `fine-light-open-strip.png` | 细指针 331px，点击漏斗后展开胶囊条（含已选胶囊与维度入口） |
| `fine-light-mood.png` | 细指针 331px，已选心情「很好」+ 标签「旅行」，心情面板展开 |
| `sandbox-moonstone-collapsed.png` | **真实 Obsidian Sandbox（moonstone）**：初始状态，胶囊条隐藏，只有搜索框 + 漏斗 |
| `sandbox-moonstone-open.png` | **真实 Obsidian Sandbox（moonstone）**：点击漏斗后展开胶囊条、选中「很好」后的状态（无旧表单、无「全部条件 ›」） |
| `fine-dark-mood.png` | 深色默认主题，已选心情 + 标签 |
| `fine-280-mood.png` | 细指针 280px 窄栏，心情五档单行不溢出 |
| `coarse-390-date.png` | 粗指针 390px（触屏模拟），44px 触控目标与日期面板 |
| `phycat-mood.png` | Phycat 主题兼容对照（非基线） |
| `mobile-04-search-result.png` | 手机布局模拟（390px、粗指针、iPhone `Platform`）：搜索「京都」结果与搜索框内 `×` 清空按钮 |
| `mobile-05-keyboard-date-picker.png` | 软键盘弹起（可视高度降至 470px）时的日期面板与右侧渐隐胶囊条 |
| `mobile-06-keyboard-mood-picker.png` | 软键盘弹起时的心情面板（五档 44px 单行不溢出，「清除此项」禁用态变淡） |

## 移动端搜索与过渡审查（390px 粗指针模拟 + Sandbox 桌面运行）

用手机布局审查台（真实 `usesPhoneLayout` 能力分支、`Platform` iPhone 模拟、真实 `view-content` DOM 层级、CDP 触控与移动视口模拟）跑过初始布局、过渡采样、快速连点、搜索与筛选组合、软键盘高度压缩（844→470px）和减弱动态效果，审查中修复了这些问题：

- **搜索草稿被筛选吞掉**：输入后 150ms 防抖窗口内立刻点心情/标签/下拉/仅收藏/清除，草稿会先落库（`flushSearchDraft`）；输入框聚焦或有未落库草稿时 `syncFilterControls` 不覆盖输入内容。
- **「清除筛选」后输入框残留文字**：`clearFilters`、`removeFilterKey('query')`、`setDateFilter`、`setInsightsFilter` 强制同步输入框并隐藏 `×`（即使输入框正处于聚焦态）。
- **中文拼音输入法误触发搜索**：加 `compositionstart` / `compositionend` 与 `event.isComposing` 保护，组词期间不触发防抖筛选。
- **手机搜索无一键清空**：Obsidian 隐藏了原生 `type=search` 的清除按钮，现补了胶囊内 `×`（`.f-search-clear`，28×28px，视觉外扩点击热区），9 语言 `clearSearch` 文案（key 总数 438）。
- **触屏点 `×` 难命中、未选条件「清除此项」像可点、面板同高切换无反馈**：胶囊 `×` 扩大透明热区（粗指针纵向各外扩 13px）；提高禁用态 CSS 特异性，改为 muted 色 + 50% 透明度；同高切换维度面板补 130ms 淡入。
- **胶囊条过渡起始高度为 0 导致没播**：`filterQuickShell.hidden = false` 移到测量 `fromHeight` 之后，高度差阈值降到 2px；实测 `anims: 1` 且高度从 0 平滑插值到 54px（触屏 44px 胶囊），结束清理内联样式。
- **软键盘弹起与横向溢出**：可视高度 470px 时搜索框（44px、16px 字号）、胶囊条、日期面板完整可见，页面横向溢出为 0；心情五档各 66×44px 单行不折行；胶囊条右端有 22px 渐隐 mask，滚到底自动去掉（`.is-at-end`）；打开/切换维度时自动把对应胶囊滚进可视区。
- **减弱动态效果**：`prefers-reduced-motion: reduce` 下展开、面板切换、收起均 `anims: 0` 即时完成，无残留内联样式。

## 验证摘要

- `npm run typecheck`、`npm test`（88 文件 / 1433 用例）、`npm run build`、`git diff --check` 全部通过。
- Sandbox 实测（`moonstone`）：初始 `filterMenuOpen === false`、胶囊条隐藏；旧表单 `.journal-timeline-filter-menu` 与「全部条件 ›」节点数均为 `0`；点漏斗后胶囊条展开并带过渡，选中「很好」后入口胶囊隐藏、已选胶囊显示；再点漏斗后收起，漏斗角标显示 `1`；测试后恢复无筛选收起状态。
- 独立评审指出的问题已修复：入口胶囊与已选胶囊重复显示、已选胶囊无法直接改值、`[hidden]` 与触屏 44px 规则因 `button` 类型选择器特异性被覆盖、细指针窄视口误开触控模拟、深色未选胶囊边框过暗等。
- 已知未验证项：真机 iOS 软键盘、原生 `input[type=date]` 滚轮弹层与拼音输入法手感仍需在你的 iPhone 上实测（Sandbox 是平板式桌面布局，审查台是无头 Chrome 的触屏与视口模拟）。
