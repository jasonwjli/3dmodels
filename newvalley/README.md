# New Valley

New Valley is a physics-driven artificial life simulation where residents pursue their own goals, learn from experience, and interact with an independently evolving ecosystem.

See the [design document](../docs/VALLEY-AUTONOMOUS-LIFE-DESIGN.md) for the architecture, milestones, and verification criteria.

## 在本机运行

使用 Node.js 22 和支持 WebGL 2 的桌面浏览器。在仓库根目录运行以下命令。

```sh
npm ci --prefix newvalley
npm start --prefix newvalley
```

如果已进入 `newvalley` 目录，首次运行 `npm ci` 安装依赖，然后用 `npm run dev` 或 `npm start` 启动同一个服务。

访问 http://127.0.0.1:4173/ 。服务只监听本机。停止服务使用 Ctrl+C。
运行 `npm test --prefix newvalley` 验证生态、计划校验、物理移动和快照恢复。

### 玩法

- 点击居民名字或侧栏卡片跟随。拖动地面平移，滚轮缩放。全景可以找回走远的居民。
- 「观察」可查看地块湿度、养分、种子和果实。暂停后用「撒种」在空地投放种子，再切换「浇水」点击同一格，继续时间观察变化。点击天气按钮切换降雨。天气每 60 模拟秒重新采样。
- 每天 240 模拟秒。1×、2×、5× 是目标速度，繁忙时模拟会降速。日志显示累计模拟时间。
- 每 10 秒将有变化的世界自动保存到浏览器 IndexedDB。暂停、切换天气、撒种、浇水时也会保存。切换标签或离开页面时会尝试补存，突然关闭可能丢失最后几秒。再次用同一浏览器、同一地址和端口打开时，自动恢复上次世界，关闭期间不会推进。
- 「保存世界」保留独立的手动存档，兼容旧版。「读取」和「重新开始」会替换自动存档，手动存档仍保留。请只打开一个游戏标签页。清理站点数据会删除存档。

### 可选的模型决策

默认运行本地策略。启用 DeepSeek 时，在与 `server.js` 同目录的 `newvalley/.env.local` 中填写以下两项。

```dotenv
DEEPSEEK_API_KEY=请替换为实际密钥
DEEPSEEK_MODEL=deepseek-flash
```

`npm run dev` 和 `npm start` 启动时均自动读取该文件。已有环境变量优先。修改后重启服务并刷新页面。`/status` 返回 `{"enabled":true}` 仅说明两个值均已设置。

密钥仅由本机 Node 服务使用。不要将它写入前端或提交到 Git。启用后会向提供方发送模拟居民的局部观测、最近记忆和身体状态，并可能产生费用。服务全局每 10 秒最多发起一次请求，未设每日预算，仅供单机开发。

「AI 待命」表示已配置，「AI 已连接」表示收到可解析的计划。居民卡片显示当前计划来源。模型能提出自己的目标和最多 12 步坐标交互，不能直接写入世界。模型超时、忙碌、输出无效或居民有紧急需要时可由本地策略接手。模型回复只在模拟时间推进时应用。读档或重开后旧回复失效。

### 原型边界

- Three.js 低多边形角色配合 Web Worker 内的 MuJoCo。物理步长 5 毫秒。肩、髋有关节，躯干有辅助平衡与推进力，木头由有力上限的弹簧模拟握持。未实现完整手指、膝踝、纯足底驱动、坡地控制或角色库 GLB 映射。
- 150 米见方的平地，三米一格。溪流是持续水源，植被按水分、光照和养分更新。种子与水用离散状态转移。树木和石块是装饰。没有完整流体、材料破坏或严格物质守恒。
- 本地策略按需求、已知地点、尝试记录与未探索区域作选择。模型可组合移动、观察、拿放和分享等操作。当前记忆和交流有限，尚无通用技能学习、完整社会推理、玩家附身或线上账户集成。

如果浏览器无法创建 WebGL 2 上下文，游戏会自动切换到 Canvas 2D 俯视地图。模拟、操作和存档保持一致。恢复 WebGL 2 后刷新页面可返回三维视图，请先保存进度。
