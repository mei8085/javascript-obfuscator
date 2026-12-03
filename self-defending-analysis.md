# `selfDefending` 与 `debugProtection` 保护机制分析报告

> 分析对象：javascript-obfuscator v5.0.0（分支 `task/752`，提交 `2878d8d`）
> 分析方式：源码走读 + 真实混淆产物运行时实测（Node v24.14.1 / V8）
> 涉及的核心实现位于 `src/custom-code-helpers/self-defending/` 与 `src/custom-code-helpers/debug-protection/`

---

## 目录

1. [执行摘要](#1-执行摘要)
2. [机制一：`selfDefending`（防格式化/防篡改）](#2-机制一selfdefending防格式化防篡改)
3. [机制二：`debugProtection`（反调试）](#3-机制二debugprotection反调试)
4. [能阻挡与无法阻挡的攻击面](#4-能阻挡与无法阻挡的攻击面)
5. [误触发分析](#5-误触发分析)
6. [性能代价](#6-性能代价)
7. [与其他混淆选项叠加的可观察行为与兼容取舍](#7-与其他混淆选项叠加的可观察行为与兼容取舍)
8. [实测数据汇总](#8-实测数据汇总)
9. [结论与使用建议](#9-结论与使用建议)

---

## 1. 执行摘要

两个选项都属于**运行时自保（self-protection）**层，而不是静态混淆层。它们在 Preparing 阶段以「自定义代码助手（Custom Code Helper）」的形式注入真实可执行的 JS 代码，与字符串数组、控制流平坦化等 AST 变换是正交关系。

| 维度 | `selfDefending` | `debugProtection` |
|---|---|---|
| 触发时机 | 脚本启动时执行一次 | 启动时执行一次；可选 `setInterval` 周期触发 |
| 核心手段 | `Function.prototype.toString` 格式检测 + 灾难性回溯正则（ReDoS） | 递归 `debugger` 语句 + 篡改自检正则 + `while(true)` 死循环 |
| 失败表现 | 美化后进入近乎无限的正则回溯，主线程挂死 | 检测到 DevTools 时反复命中断点；检测到篡改时进入死循环 |
| 强制约束 | 强制 `compact: true`（`SelfDefendingRule`） | 无强制约束 |
| 实测可绕过性 | 高（hook `bind/toString` 或静态删除即可） | 高（无 inspector 时 `debugger` 是空操作；可静态剥离） |
| 主要误伤 | 任何后置重新格式化/转译/打包都会触发 | 合法用户打开 DevTools 即被冻结；递归栈溢出被 `try/catch` 吞掉 |

**总体判断**：这两道防线能有效阻挡「随手美化后阅读」这类低成本、非对抗性分析，提高逆向的时间成本；但对具备运行时 hook 能力、可重新序列化函数、或直接做 AST 级剥离的对抗者，**不构成根本性障碍**。它们的真正风险更多在于**误触发和可用性代价**，而非被绕过。

---

## 2. 机制一：`selfDefending`（防格式化/防篡改）

### 2.1 注入结构

入口 `SelfDefendingCodeHelperGroup.appendOnPreparingStage()`（`group/SelfDefendingCodeHelperGroup.ts:62`）在调用图中随机选取一个块级作用域，前置注入两个助手：

1. **单次调用控制器** `CallsControllerFunctionCodeHelper`（模板 `SingleCallControllerTemplate.ts`）：一个闭包，保证包裹的函数**只执行一次**，执行后把 `fn` 置 `null`，后续调用返回空函数。
2. **自保函数** `SelfDefendingCodeHelper`（模板 `SelfDefendingTemplate.ts`）。

模板原文（去占位符后）：

```javascript
const sd = controller(this, function () {
    if (sd.bind().toString().indexOf('\n') !== -1) {
        return;                                   // 第一道：bind 序列化里出现换行 → 直接返回
    }
    return sd
        .toString()
        .search('(((.+)+)+)+$')                   // 第二道：嵌套量词 ReDoS 正则
        .toString()
        .constructor(sd)
        .search('(((.+)+)+)+$');
});
sd();
```

### 2.2 两道检查的实际工作原理

**第一道检查（`bind().toString()` 换行检测）**

- 设计意图：在旧版引擎中，`fn.bind()` 返回的绑定函数被某些引擎重新序列化时可能带上换行；若检测到换行说明代码被重新排版，提前 `return`，使自保逻辑「失效」以暴露篡改。
- **实测（Node v24 / 现代 V8）**：`sd.bind().toString()` 恒返回 `"function () { [native code] }"`，**不含换行**。因此这道检查在现代 V8 上**恒为 false，永远不会提前返回**，保护实际上完全压在第二道 ReDoS 上。仓库的 issue #1421 回归测试（`SelfDefendingTemplate.spec.ts:244`）正是针对「会重新序列化 `toString` 的引擎」这一行为差异编写的。

**第二道检查（`(((.+)+)+)+$` 灾难性回溯）**

这是经典的嵌套量词 ReDoS 模式。`.+`、`(.+)+`、`((.+)+)+`、`(((.+)+)+)+` 对同一段文本存在指数级的切分方式。

实测三种输入：

| 输入 `sd.toString()` | 正则行为 | 实测结果 |
|---|---|---|
| 紧凑单行（未美化，无 `\n`） | 回溯很快收敛 | **0ms 即时返回**，程序正常 |
| 含空格但无换行的长单行 | 同样即时返回 | 0ms |
| 美化后多行（含 `\n`） | 回溯路径爆炸 | **挂起**，2–3 秒后被外部 `SIGKILL`（退出码 137） |

触发条件的关键在于**换行改变了 `.+`（不匹配行终止符）的可行匹配结构**，使得引擎在大量嵌套量词组合下无法在有限时间内证伪 `$` 锚点。这不是一个真正的「无限循环」，而是指数复杂度——理论上会终止，但实际等待时间不可接受，效果等同于冻结主线程。

> 注意第二次 `.search` 前的 `.toString().constructor(sd)`：`Number.prototype.constructor`（即 `Function`）被当作构造器以 `sd` 为参数调用，构造出一个新函数再对其序列化结果跑同一正则。这一步既混淆了调用形态，又让 ReDoS 再触发一次，没有引入新的判定逻辑。

### 2.3 与 `compact` 的强绑定

`SelfDefendingRule`（`options/normalizer-rules/SelfDefendingRule.ts`）在归一化阶段无条件执行：

```typescript
if (options.selfDefending) {
    options = { ...options, compact: true, selfDefending: true };
}
```

实测即使传入 `compact: false`，输出仍为单行（自保函数所在片段无 `\n`）。这是机制成立的**前提**：只有默认产物不含换行，「美化引入换行」才能成为可区分的篡改信号。

---

## 3. 机制二：`debugProtection`（反调试）

### 3.1 三个协作助手

`DebugProtectionCodeHelperGroup`（`group/DebugProtectionCodeHelperGroup.ts:65`）注入：

| 助手 | 模板 | 作用 |
|---|---|---|
| `DebugProtectionFunctionCallCodeHelper` | `DebugProtectionFunctionCallTemplate.ts` | 启动入口，做**篡改自检**后决定正常启动还是反击 |
| `DebugProtectionFunctionCodeHelper` | `DebugProtectionFunctionTemplate.ts` + `DebuggerTemplate(.NoEval).ts` | 递归 `debugger` 主体 |
| `DebugProtectionFunctionIntervalCodeHelper` | `DebugProtectionFunctionIntervalTemplate.ts` | 可选，`setInterval(dp, interval)` 周期重入 |

### 3.2 递归 debugger 主体

```javascript
function dp(ret) {
    function debuggerProtection(counter) {
        // 字符串分支：反击死循环
        if (typeof counter === 'string') {
            return Function('while (true) {}').apply('counter');   // eval 版
            // const f = function(){ while(true){} }; return f();  // no-eval 版
        }
        // 数值分支：条件/非条件两种动态 debugger
        if (('' + counter / counter).length !== 1 || counter % 20 === 0) {
            Function('debu' + 'gger').call('action');              // 每 20 次走这条
        } else {
            Function('debu' + 'gger').apply('stateObject');
        }
        debuggerProtection(++counter);                             // 无基线递归
    }
    try {
        if (ret) return debuggerProtection;   // 'init' 真值 → 返回内部函数供自检
        else debuggerProtection(0);          // 正常启动 → 直接递归
    } catch (y) {}                            // 吞掉栈溢出等异常
}
```

**无 DevTools 时如何不卡死**：实测在 Node 中不带 inspector 时，`debugger` 语句是**空操作（0ms）**。递归没有基线终止条件，持续自增直到调用栈耗尽——实测约 **11405 帧后抛 `RangeError`**，被外层 `try/catch(y){}` 静默吞掉，函数返回，程序继续。也就是说，正常用户付出的代价是**一次性的栈增长 + 一次被吞掉的异常**，而非死循环。

**有 DevTools 时**：`debugger` 命中断点暂停。递归 + 每 20 次一次的额外断点让「继续执行（resume）」也无法摆脱，页面/标签被反复暂停，表现为冻结。

### 3.3 篡改自检（入口模板）

```javascript
const regExp1 = new RegExp('function *\\( *\\)');                       // 检测匿名函数形态
const regExp2 = new RegExp('\\+\\+ *(?:[a-zA-Z_$][0-9a-zA-Z_$]*)','i'); // 检测 ++标识符 自增
const result = dp('init');              // 拿到内部 debuggerProtection 函数
if (!regExp1.test(result + 'chain') || !regExp2.test(result + 'input')) {
    result('0');                        // 自检失败 → 字符串分支 → while(true)
} else {
    dp();                               // 自检通过 → 正常递归
}
```

在真实混淆产物上实测（通过 vm 沙箱提取内部函数 `toString()`）：

| 场景 | regExp1 | regExp2 | 结果 |
|---|---|---|---|
| 原始产物（内部含嵌套匿名函数 + `++ident`） | true | true | 走 `dp()` 正常启动 |
| 删除 `++counter` 自增（对应仓库 Variant#6） | true | **false** | 走 `result('0')` → `while(true)` 挂死（实测退出码 137） |
| 仅加空白/换行美化（token 序列不变） | true | true | 仍通过 |
| 改写为箭头函数 | **false** | true | 触发反击 |

正则之所以能在「具名函数声明」上匹配 `function ()`，是因为函数体内嵌的匿名函数字面量命中了 regExp1。这是一种**结构指纹**而非名称指纹，因此重命名变量不会触发，但改变语法结构（箭头函数、删自增）会触发。

### 3.4 eval 版与 no-eval 版

`DebugProtectionFunctionCodeHelper` 根据 target 选择模板（`DebugProtectionFunctionCodeHelper.ts:75`）：

- **eval 版**（`browser`/`node`，`DebuggerTemplate.ts`）：用 `Function('debugger')`、`Function('while(true){}')` 动态构造。实测产物含 `['constructor']('while (true) {}')` 动态执行。
- **no-eval 版**（`browser-no-eval`，`DebuggerTemplateNoEval.ts`）：使用字面量 `debugger;` 和命名函数 `function(){ while(!![]){} }`。实测产物中 **`constructor` 动态构造出现次数为 0**。

意义：在启用严格 CSP（`Content-Security-Policy` 禁用 `unsafe-eval`）的页面里，eval 版的 `Function` 构造会抛错；由于外层 `try/catch` 吞异常，**反击死循环可能无法生效（保护被静默降级）**，而 no-eval 版完全不依赖动态求值，CSP 下依然有效。

### 3.5 周期重入（interval）

`debugProtectionInterval > 0` 时注入 `that.setInterval(dp, interval)`。`that` 通过 `GlobalVariableTemplate1/2`（eval 版用 `Function('return this')`）、`GlobalVariableNoEvalTemplate`（特征检测 `window/process/global`）或 `GlobalVariableServiceWorkerTemplate`（`global`）取得全局对象。

- 实测 high-obfuscation 预设产物为 `setInterval(dp, 0xfa0)`，即 **4000ms**。
- `setInterval` 注册后立即返回，不阻塞主线程；但每次回调都是一轮递归 debugger，使攻击者**无法靠「启动瞬间没开 DevTools」绕过**——只要稍后打开调试器，下一个 tick 就会被命中。
- 代价是事件循环中常驻定时器，且每次回调重新制造一次栈增长。

---

## 4. 能阻挡与无法阻挡的攻击面

### 4.1 `selfDefending`

**能阻挡**

- 对产物直接跑 prettier / js-beautify 等**美化器后再执行**：实测美化版进入 ReDoS 挂死（137）。这是它最可靠、最主要的防护点。
- 对产物做**保留换行变化的二次转译/重新打包后直接运行**（多数 bundler/transpiler 会重排空白）。
- 提高「边美化边手工读」的低成本分析门槛。

**无法阻挡（实测验证）**

1. **Hook `Function.prototype.bind`/`toString`**：issue #1421 场景。在加载产物前注入脚本，让 `bind()` 返回的函数 `toString()` 带换行 → 第一道检查命中提前 `return`，ReDoS 被整体跳过，美化代码正常运行（实测退出码 0）。
2. **直接给 `Function.prototype.toString` 注入换行**：同样使第一道检查提前返回，绕过 ReDoS（实测退出码 0）。
3. **静态剥离自保块**：自保逻辑是独立、可定位的代码块（含特征字符串 `(((.+)+)+)+$`）。用 AST 工具按特征删除该函数声明及其调用，不影响业务逻辑。攻击者甚至不需要理解它，识别「危险正则 + 单调用控制器」模式即可批量移除。
4. **不美化直接阅读/动态分析**：在原始紧凑形态下用 AST viewer、断点、日志钩子分析，完全不触发 ReDoS。
5. **不同 JS 引擎的正则引擎差异**：ReDoS 的实际耗时依赖引擎回溯实现；线性回溯引擎或带回溯剪枝/超时机制的环境可能不被有效冻结。

### 4.2 `debugProtection`

**能阻挡**

- 打开浏览器 DevTools / 接入 inspector 并命中断点时的**交互式调试**：递归 `debugger` 让人无法顺畅单步、查看作用域。
- 「启动后再开 DevTools」的尝试（配合 interval 时）。
- 对反调试函数做**结构性删改后直接运行**：删 `++` 自增等篡改会被自检正则捕获，反被 `while(true)` 惩罚（实测挂死）。

**无法阻挡（实测验证/原理性限制）**

1. **不打开调试器的分析**：无 inspector 时 `debugger` 是空操作（实测 0ms），递归以栈溢出 + 被吞异常安静结束。纯日志、`console` hook、代理对象、插桩等**非断点分析完全不受影响**。
2. **静态剥离**：`dp` 函数、其调用、interval 都是独立节点，AST 级删除即可。自检正则只防「改坏了还运行」，防不住「干净地整块删掉」。
3. **条件断点 / 断点禁用**：在 DevTools 里对 `debugger` 语句设置「永不暂停」、用浏览器的「禁用断点」开关，或直接 override `Function` 构造器使 `Function('debugger')` 返回空函数，递归照常跑完（栈溢出被吞），不影响业务。
4. **CSP 禁 eval 环境下的 eval 版**：`Function(...)` 抛错被 `try/catch` 吞，反击 `while(true)` 无法建立，保护静默失效。
5. **栈溢出即终止**：递归靠 `RangeError` 收尾，攻击者甚至可以利用这一点——它天然有界，不会真正无限占用。
6. **Worker / 上下文隔离**：调试保护作用于当前执行上下文；把业务逻辑放进独立 Worker、或在隔离 realm 里分析，可避开主线程的暂停风暴。
7. **`setInterval` 可被接管**：hook 全局 `setInterval` 使其不注册回调，周期重入即失效（no-eval 版虽改了取全局对象的方式，但仍调用全局 `setInterval`）。

### 4.3 两者共同的根本边界

- 它们都是**运行在攻击者可控环境里的客户端逻辑**，攻击者掌握运行时的最终控制权（可 hook 任意内建、可改 AST、可换引擎）。
- 自检只覆盖「自身代码被改坏」的情形，**覆盖不到「自身被整块移除」或「内建被提前 hook」**。
- 没有任何服务端绑定、完整性签名或环境证明，因此无法防御有准备的对抗者，只能抬高自动化/低技能分析的成本。

---

## 5. 误触发分析

### 5.1 `selfDefending` 的误触发

| 误触发场景 | 原因 | 后果 |
|---|---|---|
| 混淆后再用 prettier/eslint --fix/terser 等处理产物 | 引入换行 → ReDoS | 主线程挂死，**代码不可用** |
| 产物经过二次打包（webpack/rollup 二次处理、代码拼接注入横幅） | 重排空白或在函数内插入语句 | 可能触发 |
| 某些监控/APM Agent 在加载时包裹或重序列化函数 | 改变 `toString` 输出 | 行为依赖引擎，可能提前 return 或触发 |
| 引擎差异（重新序列化 `bind` 的运行时，issue #1421） | 第一道检查命中 | 自保被**跳过（假阴性，保护失效而非崩溃）** |
| 与需要后置转译的交付流水线集成 | 任何重格式化 | 与上同 |

README 明确警告：*「Don't change obfuscated code in any way after obfuscation ... any change like uglifying ... can trigger self defending」*。这意味着 `selfDefending` 与「混淆后还有构建步骤」的工程流程天然冲突。

### 5.2 `debugProtection` 的误触发

| 误触发场景 | 后果 |
|---|---|
| **合法用户/开发者自己打开 DevTools**（线上排障、用户反馈时按 F12） | 标签页被冻结，这是最主要的误伤，README 亦警告「Can freeze your browser」 |
| 浏览器扩展、错误监控、自动化测试（Selenium/Puppeteer 带 inspector）附着 | 可能命中断点、拖慢或卡住 |
| 每次启动固定制造 ~1.1 万层递归 + 一次 `RangeError` | 低端设备/受限栈环境下额外启动延迟；异常被吞但仍有栈分配成本 |
| interval 常驻 | 页面生命周期内周期性栈增长，长时间运行的 SPA 需评估 |
| CSP 禁 eval 且用 eval 版 | 不崩溃，但保护静默降级，给人「已保护」的错觉 |
| Node 服务启用 `--inspect` 排障 | 调试体验被破坏 |

### 5.3 误触发的不对称性

- `selfDefending` 的误伤是**二元的**：要么正常、要么挂死，且挂死发生在每次执行，极易在测试阶段暴露。
- `debugProtection` 的误伤是**条件性的**：只在调试器/inspector 出现时发作，常规功能测试难以覆盖，更容易泄漏到生产环境影响真实用户与一线排障。

---

## 6. 性能代价

### 6.1 产物体积（同一输入，实测字符数）

| 配置 | 输出字符数 | 相对基线增量 |
|---|---|---|
| 基线（仅 compact，关 stringArray） | 172 | — |
| `selfDefending` | 691 | **+519（约 4 倍）** |
| `debugProtection` | 1,246 | +1,074 |
| `debugProtection` + interval(4000) | 1,527 | +1,355 |
| 两者全开 + interval | 2,042 | +1,870 |

绝对增量在数百到两千字符级别，对单文件可忽略；但对大量小文件批量混淆会累积。

### 6.2 运行时启动开销（Node 子进程实测，含 Node 自身启动基线，5 次均值）

| 样本 | 平均进程耗时 |
|---|---|
| `selfDefending` | 29.8 ms |
| `debugProtection`（eval） | 48.7 ms |
| `debugProtection`（no-eval） | 34.9 ms |

- `selfDefending` 在**未触发**（紧凑形态）时仅多跑两次即时返回的正则，单次开销很小。
- `debugProtection` 的成本来自万级递归栈分配与一次被吞的 `RangeError`；eval 版还多了 `Function` 动态构造，故比 no-eval 版慢约 40%。
- 触发态代价是**非线性/不可用**而非线性变慢：ReDoS 与 `while(true)` 都是冻结，无吞吐量可言。

### 6.3 持续开销

- 不带 interval：保护逻辑只在启动执行一次，稳态运行零开销。
- 带 interval：每 `interval` ms 一轮递归 + 异常，长期占用事件循环槽位；interval 越小越激进，README 建议 2000–4000ms。

---

## 7. 与其他混淆选项叠加的可观察行为与兼容取舍

实测各组合（均能成功生成，除特别注明）：

| 组合 | 可观察行为 / 取舍 |
|---|---|
| `selfDefending` + `compact:false` | `SelfDefendingRule` 强制改回 `compact:true`，用户设置被忽略（实测输出仍单行） |
| `selfDefending` + `controlFlowFlattening` | 正常生成（实测 1490 字符）。自保函数被插入到随机块级作用域，与 switch 平坦化共存；但 CFF 本身已大幅降低可读性，SD 的边际收益主要是防美化 |
| `selfDefending` + `deadCodeInjection` | 正常生成（1827 字符）。死代码块不影响 `toString` 指纹，两者独立 |
| `selfDefending` + `stringArray`(rc4) | 正常生成（5698 字符）。ReDoS 特征字符串等字面量可能被收入加密字符串数组，**静态特征 `(((.+)+)+)+$` 不再明文可见**，提高了基于特征字符串的静态识别/剥离难度，但运行时还原后机制不变 |
| `debugProtection` + `disableConsoleOutput` | 正常生成（2235 字符）。互补：DP 挡断点，console 禁用挡日志分析；但叠加后合法排障几乎不可能，误伤放大 |
| `selfDefending` + `domainLock` | 正常生成（3475 字符）。注意 `domainLock` 仅允许 `browser`/`browser-no-eval` target（`Options.ts:141` 校验），`node` target 不可用 |
| `debugProtection`，target=`node` | 可用。`debugger` 在无 inspector 时空操作，价值有限；主要防 `--inspect` 调试 |
| `debugProtection`，target=`browser-no-eval` | 切换 no-eval 模板，零 `Function` 动态构造，**CSP 友好**，代价是反击死循环改用字面量 `while(!![]){}` |
| `debugProtection`，target=`service-worker` | 可用（枚举值为 `service-worker`，传错会校验失败）。全局对象经 `GlobalVariableServiceWorkerTemplate` 取 `global`；SW 无 window/DOM，interval 行为受 SW 生命周期约束 |
| `selfDefending` + 后置美化/压缩 | **不兼容**，运行即挂死（见 §5.1） |
| high-obfuscation 预设 | 默认开启 `debugProtection:true` + `debugProtectionInterval:4000`（`HighObfuscation.ts`），但**不开** `selfDefending`；low 预设反而开启 `selfDefending`（`LowObfuscation.ts`） |

### 7.1 关键兼容取舍

1. **CSP 取舍**：面向带严格 CSP 的现代 Web 应用，反调试应选 `browser-no-eval`，否则 eval 模板在禁 `unsafe-eval` 时静默降级。
2. **流水线取舍**：任何「混淆后还要被工具重新排版」的流程都不能开 `selfDefending`；它必须是交付前最后一步。
3. **可维护性取舍**：`debugProtection` + `disableConsoleOutput` + interval 全开后，线上问题将无法用常规 DevTools 排查，需保留未保护的内部构建用于排障。
4. **目标环境取舍**：`domainLock` 不支持 node；`service-worker` 无 DOM 且生命周期独立，interval 调试保护的实际效果受限。
5. **特征隐藏取舍**：与字符串数组加密叠加可隐藏 ReDoS/`debugger` 明文字面量，增加静态识别成本，但挡不住运行时 hook 与 AST 剥离。
6. **指令序言（directive prologue）**：issue #1475 回归测试确保这些助手不会被插到 `'use strict'` 等指令之前而破坏严格模式；三种保护助手在严格模式下行为已被测试覆盖（`issue1475.spec.ts`）。

---

## 8. 实测数据汇总

所有结论来自对真实混淆产物的运行时实验（脚本位于临时实验目录，未改动仓库源码）：

| 实验 | 命令/方式 | 结果 |
|---|---|---|
| 现代 V8 `bind().toString()` | Node v24 | 恒为 `function () { [native code] }`，无 `\n`，第一道 SD 检查恒不触发 |
| ReDoS 单行输入 | `.search('(((.+)+)+)+$')` | 0ms 即时返回 |
| ReDoS 多行（美化后）输入 | 同上 | 挂起，SIGKILL 退出码 137 |
| 美化后运行 SD 样本 | `js-beautify` 后 `node` | 挂死（137）；原始紧凑样本退出码 0 |
| 绕过 #1：hook `bind.toString` 注入换行 | issue #1421 复现 | 美化代码正常运行，退出码 0 |
| 绕过 #2：hook `Function.toString` 注入换行 | 前置脚本 | 退出码 0，ReDoS 被跳过 |
| DP 无 inspector 的 `debugger` | 直接运行 | 0ms 空操作 |
| DP 递归终止 | 计数实测 | 约 11405 帧后 `RangeError`，被 `try/catch` 吞 |
| DP 篡改（删 `++`） | `sed` 改写产物 | 自检 regExp2 失败 → `while(true)` 挂死（137） |
| 自检正则原始产物 | vm 提取内部函数 | regExp1/regExp2 均 true；箭头函数形态 regExp1 false |
| eval vs no-eval 动态构造 | 产物特征扫描 | eval 版含 `constructor('while (true) {}')`；no-eval 版 `constructor` 出现 0 次 |
| interval 周期 | high 预设产物 | `setInterval(dp, 0xfa0)` = 4000ms |
| 体积/启动开销 | 见 §6 | SD +519 字符；DP 启动 35–49ms 量级 |
| target/选项组合 | 批量生成 | 见 §7 表，除枚举值错误外均成功 |

---

## 9. 结论与使用建议

### 9.1 保护能力定位

- `selfDefending` 与 `debugProtection` 是**提高逆向成本的减速带，而非安全边界**。它们对「美化即读」「开 DevTools 即调」这类低成本分析有效，对运行时 hook、AST 剥离、引擎差异、非断点动态分析均无根本防御。
- 两者的自检都只能发现「被改坏」，发现不了「被干净移除」或「内建被提前劫持」。

### 9.2 工程建议

1. **默认关闭，按需开启**：两者默认 `false` 是合理的。仅在确有强知识产权保护诉求、且能接受可用性代价时启用。
2. **`selfDefending` 必须是交付前最后一步**：开启后禁止任何后置美化/转译/二次打包；在 CI 中加一道「保护产物不再被加工」的约束。
3. **严格 CSP 环境用 `browser-no-eval`**：避免 eval 版反调试被静默降级。
4. **谨慎使用 `debugProtectionInterval`**：它能防「延后开 DevTools」，但会放大误伤与长期开销；线上若开启，务必保留未保护的内部排障构建。
5. **避免与 `disableConsoleOutput` 在生产无脑叠加**：否则线上故障几乎无法自助排查。
6. **不要以此保护真正的秘密**：密钥、令牌等仍须放在服务端；客户端自保无法对抗有准备的攻击者。
7. **依赖多层防护而非单点**：字符串数组加密（隐藏明文字面量）、控制流平坦化、domainLock、服务端校验等组合使用，才能把单点绕过的成本叠加起来。
8. **关注引擎差异回归**：issue #1421 表明 `toString` 行为随引擎演变，现代 V8 上第一道 SD 检查已名存实亡；未来引擎对 ReDoS 的缓解（如回溯上限）可能进一步削弱第二道检查，需以回归测试持续验证实际效果。

---

### 附：关键源码索引

| 内容 | 路径 |
|---|---|
| 自保模板（ReDoS） | `src/custom-code-helpers/self-defending/templates/SelfDefendingTemplate.ts` |
| 自保注入组 | `src/custom-code-helpers/self-defending/group/SelfDefendingCodeHelperGroup.ts` |
| 强制 compact 规则 | `src/options/normalizer-rules/SelfDefendingRule.ts` |
| 反调试主模板 | `src/custom-code-helpers/debug-protection/templates/debug-protection-function/DebugProtectionFunctionTemplate.ts` |
| debugger（eval/no-eval） | `.../DebuggerTemplate.ts`、`.../DebuggerTemplateNoEval.ts` |
| 篡改自检入口 | `.../debug-protection-function-call/DebugProtectionFunctionCallTemplate.ts` |
| 周期重入 | `.../debug-protection-function-interval/DebugProtectionFunctionIntervalTemplate.ts` |
| 反调试注入组 | `src/custom-code-helpers/debug-protection/group/DebugProtectionCodeHelperGroup.ts` |
| 单次调用控制器 | `src/custom-code-helpers/common/templates/SingleCallControllerTemplate.ts` |
| 全局对象模板 | `src/custom-code-helpers/common/templates/GlobalVariable*.ts` |
| 引擎差异回归（#1421） | `test/functional-tests/custom-code-helpers/self-defending/templates/SelfDefendingTemplate.spec.ts` |
| 指令序言回归（#1475） | `test/functional-tests/issues/issue1475.spec.ts` |
| 运行时性能测试 | `test/performance-tests/SelfDefendingRuntimePerformance.spec.ts` |
