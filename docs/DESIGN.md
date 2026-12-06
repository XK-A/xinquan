# 信权 产品与技术架构设计文档（RFC v1.0）

> 本文档完整定义 **信权（Xinquan）** 的产品规则、治理闭环、安全与隐私模型、核心算法、数据模型、API 规划及自部署架构，作为 MVP 开发与 GitHub 开源协作的唯一事实来源。

---

## 1. 系统定位与核心原则

- **形态**：移动端优先的响应式 Web 应用 / PWA（支持一键添加到手机桌面全屏运行），提供规范的 REST API，为后续开源通用客户端 App（输入学校域名即可接入任意自建节点）做好解耦。
- **部署模式**：单校独立部署实例，支持高校官方信息中心或学生自治团队通过 Docker Compose 一键自托管。
- **开源协议**：**AGPL-3.0**（强制要求任何修改源码并对外提供网络服务的部署方公开其修改后的全部源码，防止暗中移除透明审计日志或篡改排序逻辑）。

---

## 2. 角色与权限矩阵

| 能力 / 角色 | 校外访客（未登录/未认证） | 认证学生（前台纯假名） | 校方官方账号（蓝 V 认证） | 站点管理员 |
| :--- | :---: | :---: | :---: | :---: |
| 浏览广场、热榜、反映榜、回应归档 | ✅ | ✅ | ✅ | ✅ |
| 浏览公开投票结果、校园大事、透明审计日志 | ✅ | ✅ | ✅ | ✅ |
| 发帖（含勾选“提交至反映榜”）、自由标签 | ❌ | ✅ | ✅（官方说明/公告） | ❌（需独立业务号） |
| 评论、点赞、转发引用、@提及 | ❌ | ✅ | ✅ | ❌ |
| 发起 / 接受“交换微信联系方式” | ❌ | ✅ | ❌ | ❌ |
| 参与校方公开投票、满意度表态 | ❌ | ✅（一人一票） | ❌ | ❌ |
| 对反映榜必答清单发布官方回应与状态 | ❌ | ❌ | ✅ | ❌ |
| 发起校方公开投票、发布“校园大事” | ❌ | ❌ | ✅ | ❌ |
| 学生证人工审核、生成邀请码 | ❌ | ❌ | ❌ | ✅ |
| 删帖、封禁账号、底线合规实名溯源 | ❌ | ❌ | ❌ | ✅（**强制写入公开透明日志**） |

> **关键隔离原则**：**校方官方账号**只负责回应反映、发起投票、发布校园大事，默认**不拥有**删帖、封号和实名溯源权限，实现运营回应与内容执法分权。

---

## 3. 身份验证与匿名保密架构

### 3.1 混合三合一验证模式（后台可自由开关）

部署者在站点初始化或后台配置中可独立开关以下三种学生身份验证方式：

1. **校园邮箱后缀验证**：配置允许的域名白名单（如 `@xxx.edu.cn`、`@stu.xxx.edu.cn`），发送一次性验证码完成绑定，同一邮箱哈希仅允许注册 1 个活跃学生账号。
2. **学生证人工审核**：学生上传打码/完整学生证或学信网截图至受保护存储桶，管理员在审核队列确认通过后自动永久删除原图（仅保留脱敏学号哈希与加密密文），避免证件原图长期留存泄露风险。
3. **邀请码注册**：管理员批量生成一次性单用邀请码（可带批次备注，如“2026秋季新生批次”），适用于无校园邮箱或学生自发建站场景。

### 3.2 前台纯假名与底层审计隔离设计

- **前台用户名模式（Pure Pseudonym）**：
  - 验证通过后，学生自主设定唯一 `handle`（如 `@midnight_cat`）、昵称与头像。
  - 严禁在任何公开 API 或页面中返回真实姓名、学号、校园邮箱或验证材料；也不提供单帖临时匿名开关，鼓励为自己假名主页下的长期声誉负责。
- **底层双表加密隔离（Identity Vault）**：
  - 公开业务表 `users` 与隐私表 `identity_vault` 严格分表存储。
  - `identity_vault` 存放 `identity_hash`（加盐 HMAC-SHA256，用于唯一性防重复注册，不可逆）与 `encrypted_real_identity`（使用独立部署密钥 `IDENTITY_VAULT_KEY` 进行 AES-256-GCM 加密的真实学号/邮箱密文）。
  - 常规业务查询完全不加载 `identity_vault`，只有触发专门的**实名溯源审计接口**时才允许读取解密。
- **反查实名硬性制约**：
  - 仅限应对违法、暴力威胁或严重恶意造谣等法律底线事件。
  - 调用解密接口时，管理员**必须**选择合规类别并填写不少于 20 字的具体事由与关联帖子/用户 ID；系统在返回结果的同时**原子性写入公开的《站务透明度日志》**（展示“何时、由哪位管理员、因何理由对某账号执行了 1 次实名溯源”，不公开被查者的真实姓名，但向全校公开此次权力调用，且向当事人站内通知）。

---

## 4. 广场内容、社交互动与“交换微信”机制

### 4.1 轻量图文广场信息流
- **发帖内容**：短文本（默认上限 2000 字，支持 Markdown 基础换行与链接自动识别）、最多 9 张图片（客户端压缩 + 服务端转 WebP 剥离 EXIF 地理位置等隐私元数据）。
- **自由话题标签**：解析正文中 `#话题#` 或独立标签输入框，不强制绑定学校部门；若用户希望进入本周反映榜，只需在发帖时主动勾选 **「提交至反映榜」** 开关。
- **互动能力**：点赞、二级楼中楼评论、引用转发（Quote Post）、`@handle` 提及与站内通知。

### 4.2 双向同意的“交换微信联系方式”
在完全不引入重型即时通讯（IM）的前提下，满足组队、失物招领、社团招新等真实校园社交需求：
1. **默认关闭**：用户在个人设置中可选择填写微信号（后端使用独立密钥加密存储）并开启“允许接收交换微信请求”（默认关闭）。
2. **单向发起**：认证学生 A 可在 B 的主页或某条帖子下点击“请求交换微信”，并附带一句简短说明（如“想一起拼车去高铁站”）；系统对单日发起次数限流防骚扰。
3. **双向解锁**：只有当 B 明确点击**“同意交换”**后，双方才在站内通知中各自看到对方的微信号（支持设置 24 小时后自动销毁展示记录，并随时可撤回/拉黑）。

---

## 5. 双榜排名算法与防刷机制

所有排名公式均在站内《榜单规则说明》页面向全体师生公开，参数可通过站点配置调整并公开展示当前值。

### 5.1 有效点击去重防刷
为防止单人反复刷新（F5）劫持热榜或反映榜，定义**有效点击（Effective View）**：
- 借助 Redis `SET` / `HyperLogLog` 或键 `view:{postId}:{viewerKey}`（TTL = 24 小时）：
  - 已登录认证用户：`viewerKey = user:{userId}`
  - 未登录访客：`viewerKey = ip:{sha256(ip + dailySalt)}`
- 同一 `viewerKey` 在 24 小时内对同一帖子只计 **1 次**有效点击。
- **外部访客约束**：未登录外部访客的有效点击默认不计入反映榜（防止校外流量操控校内反映议程），仅认证本校用户的有效点击与点赞计入反映榜权重。

### 5.2 计分公式

设某帖子的统计数据为：
- $L$：认证学生的点赞数（Like Count，一人一赞，可取消）
- $V$：有效去重点击数（Effective View Count）
- $W_L$：点赞权重（默认 $W_L = 10$）
- $W_V$：有效点击权重（默认 $W_V = 1$）
- $T$：帖子发布至今的小时数
- $G$：重力时间衰减系数（默认 $G = 1.5$）

1. **热榜（Hot List，收录全站所有帖子）**：引入时间衰减，确保每天都有新鲜话题浮现：
   $$\text{HotScore} = \frac{L \times W_L + V \times W_V}{(T + 2)^{G}}$$

2. **反映榜（Feedback List，仅收录勾选“提交至反映榜”且归属于当前结算周期的帖子）**：**不设时间衰减**，确保周一和周六发布的反映帖在本周内公平竞争：
   $$\text{FeedbackScore} = L_{\text{verified}} \times W_L + V_{\text{verified}} \times W_V$$

---

## 6. 反映榜每周结算与校方问责闭环

### 6.1 状态机流转

```mermaid
stateDiagram-v2
    [*] --> ActiveInWeek : 学生发帖并勾选“提交至反映榜”
    ActiveInWeek --> NotSelected : 周结时未进入 Top N（归档留存，仍可讨论）
    ActiveInWeek --> PendingResponse : 周结定时任务锁定为本周 Top N 必答清单
    PendingResponse --> Responded : 校方在 SLA 期限内发布官方回应\n(已解决 / 处理中 / 无法解决及理由)
    PendingResponse --> Overdue : 超过 SLA 期限（默认 7 天）仍未回应\n自动置顶并打上“校方逾期未回应”公开警示标
    Overdue --> RespondedLate : 校方逾期补回应\n（保留“曾逾期 X 天”历史标记）
    Responded --> SatisfactionVoting : 开放认证学生“满意 / 不满意”公开表态
    RespondedLate --> SatisfactionVoting : 开放认证学生“满意 / 不满意”公开表态
```

### 6.2 关键机制细节
- **定时结算任务**：默认每周日 24:00（站点可配置周结时间与 Top N 数量，默认 `N = 10`）由定时任务原子性生成一期 `FeedbackCycle` 快照，将当期 Top N 写入 `feedback_tickets` 表，锁定名次与得分快照。
- **官方回应结构化**：校方官方账号提交回应时必须选择状态（`RESOLVED` 已解决 / `IN_PROGRESS` 处理中 / `DECLINED` 无法解决及理由），支持附带图文附件及后续多次**进度追加更新**（不可静默覆盖旧回应，所有历史版本保留）。
- **逾期公开警示**：每日定时巡检超过 `deadline_at`（默认结算后 7 天）且未回应的工单，自动标记为 `OVERDUE`，在首页反映榜顶部与工单档案页置顶高亮显示**“校方逾期 X 天未回应”**。
- **学生满意度表态**：校方回应后，所有认证学生可对该回应投出 1 票**“满意”**或**“不满意”**（可改选），实时展示满意度百分比与参与人数，作为公开舆论监督指标。

---

## 7. 校方公开投票与校园大事

### 7.1 校方公开投票（Official Public Polls）
- **发起方式**：仅校方官方账号可发起；支持直接关联某条反映榜工单（实现“反映 → 回应 → 公开表决”闭环）。
- **核心要素**：投票标题、详细背景说明、单选/多选配置、截止时间、**法定最低参与率（Quorum，如占当前活跃认证学生数的 20%）**、以及**是否具有约束力**声明（`BINDING` 校方承诺执行 / `CONSULTATIVE` 民意参考）。
- **一人一票且匿名可改票设计**：
  - 允许认证学生在投票截止前修改自己的选择，且实时公开各选项票数与全校参与率。
  - 数据库存储投票记录表 `poll_votes`（`UNIQUE(poll_id, user_id)`）仅通过 `user_id`（前台假名 ID）关联，与真实学号表完全隔离；公开接口仅聚合返回总票数，**严禁任何前台或管理端接口按用户查看单个学生的投票选项**。
  - 截止后自动锁定结果，计算是否达到 Quorum，永久归档展示。

### 7.2 校园大事（Campus Major Events & Calendar）
- 定位为**校方重大公告与校园日程表**，独立于校园广场信息流，确保关键校园信息不被刷屏淹没。
- **分类支持**：重大通知、制度/政策变动、校历关键节点（选课/考试/放假）、全校大型活动预告。
- **视图模式**：顶部支持“重要置顶公告”，下方提供**公告流视图**与**按月日程时间轴视图**；每条校园大事支持关联讨论帖或开启下方评论区供认证学生提问。

---

## 8. 阳光透明审计日志（不可篡改防滥用设计）

为了制衡服务器管理员的删帖、封号与底线实名溯源权力，系统内置**公开只追加《站务透明度日志》**：

1. **强制覆盖范围**：
   - 删除/折叠帖子或评论（`DELETE_POST` / `DELETE_COMMENT`）
   - 封禁/禁言/解封账号（`BAN_USER` / `UNBAN_USER`）
   - 底线合规实名溯源（`TRACE_IDENTITY`）
   - 修改榜单算法权重或周结核心参数（`UPDATE_GOVERNANCE_CONFIG`）
2. **强制理由与删除留痕**：
   - 上述操作在 API 层强校验 `reason`（必填，不可为空），并与主操作在同一数据库事务内写入 `transparency_logs`。
   - 被删除的帖子不物理抹除占位，前台统一显示灰色占位卡片：**「该内容已由管理员 [AdminHandle] 于 YYYY-MM-DD HH:mm 删除，原因：xxx（查看透明度日志）」**，彻底消灭静默删帖。
3. **防篡改哈希链（Hash Chain）**：
   - 每条日志记录包含 `prev_hash`（上一条日志的 SHA-256）与 `entry_hash = SHA256(prev_hash + seq + actor_id + action + target_id + reason + created_at)`。
   - 公开页面提供一键**“校验日志链完整性”**接口，如果有人绕过系统直接篡改或删改数据库中的历史审计行，哈希链校验将立即暴露断链异常。

---

## 9. 数据库核心模型（ER 图）

```mermaid
erDiagram
    users ||--|| identity_vault : "1:1 加密隔离"
    users ||--o{ posts : "发布"
    users ||--o{ comments : "评论"
    users ||--o{ post_likes : "点赞"
    users ||--o{ wechat_exchange_requests : "发起/接收"
    posts ||--o{ comments : "包含"
    posts ||--o{ post_likes : "获得"
    posts ||--o{ post_tags : "关联标签"
    tags ||--o{ post_tags : "标记"
    feedback_cycles ||--o{ feedback_tickets : "周结锁定 Top N"
    posts ||--o| feedback_tickets : "入选必答"
    feedback_tickets ||--o{ official_responses : "校方回应与进展"
    feedback_tickets ||--o{ satisfaction_votes : "学生满意度表态"
    polls ||--o{ poll_options : "包含选项"
    polls ||--o{ poll_votes : "一人一票"
    feedback_tickets ||--o{ polls : "可触发投票"
    campus_events }o--|| users : "校方发布"
    transparency_logs }o--|| users : "管理员执行留痕"
```

### 核心数据表要点说明
- `users`：`id`, `handle`(unique), `display_name`, `avatar_url`, `role`(`STUDENT` | `OFFICIAL` | `ADMIN`), `status`(`ACTIVE` | `MUTED` | `BANNED`), `wechat_encrypted`, `allow_wechat_exchange`, `created_at`
- `identity_vault`：`user_id`(PK), `verify_method`(`EMAIL` | `STUDENT_CARD` | `INVITE_CODE`), `identity_hash`(unique), `encrypted_real_identity`, `verified_at`
- `posts`：`id`, `author_id`, `content`, `images_json`, `quote_post_id`, `is_feedback`(boolean), `cycle_id`(nullable), `effective_views`, `likes_count`, `comments_count`, `status`(`PUBLISHED` | `DELETED`), `deleted_reason`, `deleted_log_id`, `created_at`
- `feedback_cycles`：`id`, `week_label`(如 `2026-W49`), `starts_at`, `ends_at`, `settled_at`, `top_n`, `response_sla_days`
- `feedback_tickets`：`id`, `cycle_id`, `post_id`, `rank`, `snapshot_score`, `status`(`PENDING` | `IN_PROGRESS` | `RESOLVED` | `DECLINED` | `OVERDUE`), `deadline_at`, `first_responded_at`, `was_overdue`
- `transparency_logs`：`seq`(bigserial PK), `actor_id`, `action`, `target_type`, `target_id`, `reason`, `metadata_json`, `prev_hash`, `entry_hash`, `created_at`

---

## 10. 系统与部署架构

```mermaid
flowchart LR
    Client["手机 PWA / 桌面浏览器 / 未来开源通用 App"] --> Proxy["Nginx / Caddy (自动 HTTPS)"]
    Proxy --> App["Next.js 全栈应用\n(App Router + REST API + Cron Worker)"]
    App --> PG["PostgreSQL\n(核心业务 + 加密身份库 + 哈希链审计日志)"]
    App --> Redis["Redis\n(有效点击去重 + 限流 + 队列)"]
    App --> S3["本地存储卷 / MinIO / S3\n(压缩去EXIF后的帖子图片)"]
```

### 一键自部署体验（Docker Compose 目标）
任何学校或学生团队只需：
1. `git clone https://github.com/XK-A/xinquan.git`
2. 复制 `.env.example` 为 `.env` 并填写校名、域名、`IDENTITY_VAULT_KEY` 与数据库密码；
3. 运行 `docker compose up -d`；
4. 访问首页自动进入一次性初始化向导，创建首个站点管理员和校方官方账号，配置允许的校园邮箱后缀与验证开关即可上线。

---

## 11. 核心 API 规划（RESTful 摘要）

- **认证与验证**：`POST /api/auth/register/email`, `POST /api/auth/register/card`, `POST /api/auth/register/invite`, `POST /api/auth/login`, `GET /api/auth/me`
- **广场与双榜**：`GET /api/posts?feed=latest|hot|feedback&tag=...`, `POST /api/posts`, `POST /api/posts/:id/view`, `POST /api/posts/:id/like`, `GET/POST /api/posts/:id/comments`
- **反映榜与周结**：`GET /api/feedback/cycles`, `GET /api/feedback/tickets`, `POST /api/feedback/tickets/:id/respond`（校方）, `POST /api/feedback/tickets/:id/satisfaction`（学生）
- **校方公开投票**：`GET/POST /api/polls`, `POST /api/polls/:id/vote`
- **校园大事**：`GET/POST /api/events?view=list|calendar&month=YYYY-MM`
- **交换微信**：`POST /api/wechat-requests`, `PATCH /api/wechat-requests/:id`（同意/拒绝）
- **透明治理与管理**：`GET /api/transparency-logs`, `GET /api/transparency-logs/verify-chain`, `POST /api/admin/moderate`, `POST /api/admin/trace-identity`
