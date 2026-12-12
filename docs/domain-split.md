# 念归域名分工

目标：`https://memora.jyonn.space` 由 GitHub Pages 托管前端，`https://api.memora.jyonn.space` 由腾讯云托管后端。旧的部署记录中把主域名写作腾讯云入口，那是切换前的历史状态，不作为新配置使用。

## 当前交付与边界

- `npm run build:pages -- pages-output` 无需数据库或运行密钥。默认构建筹备首页、开放前隐私说明、虚构纪念页和相册，不出现登录、上传或收集信息的入口。`pages-output` 应是一个不存在的目录。真实姓名、邀请、照片、回忆、会话和环境文件不进入发布包。
- 官网可选启用静态邮箱登录、首次创建和「我的纪念空间」目录，并调用腾讯云的 `/api/v1/`。登录凭证留在 API 域的 HttpOnly Cookie，不写入前端存储。动态目录仅加载已获授权的空间摘要，查找不上传关键词；待确认交接或协管只显示数量。管理、现有邀请和私人草稿仍由腾讯云动态渲染。只在 API 配置念归专属友间客户端后，官网登录才显示友间选项；批准授权后回到官网的初始目的地，发起授权及回调始终由 API 域处理。
- 同一开关下可以验收官网邀请接收页 `/invite/#<邀请码>`。片段不会发往 Pages 主机，只有专用 API 的请求体携带邀请码；预览返回通用信息，主动确认后才授予访问权限。私密空间随后打开官网 `/remember/#<空间标识>`，可读故事、翻阅完整相册和已展示的亲友回忆、点灯及写回忆。读写分别核验权限且禁用缓存；点灯状态、回忆回执及审核规则与完整纪念页共用。公开纪念页、原相册地址、照片反馈和「我的回忆」继续由后端提供。管理页继续生成原邀请地址，原入口不变。
- 复制、转发和二维码仍使用原邀请 `/i/<邀请码>`。官网阅读和 API 验证通过后，可独立启用腾讯云的 `WEB_INVITE_READING=1`：亲友在原邀请页主动确认，后端验证已保存的访客凭证后，才把支持的浏览器送往官网私密阅读页。只转交空间标识，不转交邀请码。公开空间、不支持所需脚本能力以及未打开开关时，原阅读方式不变。出现问题可单独关闭此开关，不更换任何邀请。
- 「离开共享设备」由 API 清除当前浏览器登录和邀请权限。完成页向官网的空白通知页只发送清除信号，不发送姓名、邀请码或凭证。即使浏览器阻断跨域通知，官网阅读页退到后台时也会遮住内容；切回后向 API 核对，只有成功才恢复原处。断网保持遮挡；确认权限结束就清除内容和暂存。管理目录也在重新获得焦点时核对权限。
- 「我的纪念空间」为负责人提供官网的故事编辑与邀请管理。故事遇到并发修改或可见范围变化时必须重新核对，不读取或覆盖私人草稿正文；有效和最近到期的邀请列表不加载可访问的链接，只在生成、续发或主动再次分享时返回对应链接。公开设置、交接和私人草稿仍可在完整管理页操作。
- 确认正式 HTTPS 和邮件后，在腾讯云配置 `WEB_ORIGIN=https://memora.jyonn.space`，并在 GitHub 仓库变量设置 `MEMORA_PAGES_START=1`，重新运行 Pages 工作流。未开启时官网只展示筹备页和虚构示例，不提前引导登录。生产只允许指定的官网与 API 域名组合；未迁移路由不开放给跨域请求。新建空间仍默认私密；成功后暂时跳转到后端管理页，不改已有私人草稿。
- 后续迁移管理、纪念空间和分享路由时，必须回归权限撤销、导出、图片保护及公开链接被直接打开时的行为。Pages 本身不能生成真实纪念页的服务端 HTML 或分享元信息，需要为搜索和分享另行设计，并验证前后路径兼容。

## 发布顺序

1. 腾讯云先配 API 子域、独立 HTTPS 证书与 `APP_ORIGIN=https://api.memora.jyonn.space`。使用同一正式库和发行阶段，原站仍保留时不启动第二个写实例。首次放行仍须通过实际发信、备份恢复和 [上线验收](launch.md)。友间使用新的精确回调 `https://api.memora.jyonn.space/auth/frienden/callback`，不能借用其他产品客户端。
2. 确认 GitHub 目标仓库、账号和 Pages 权限。在仓库 Pages 选择 GitHub Actions；在 `main` 手动运行 `Publish Memora public pages`。只发布生成目录，不发布工作区。先按 GitHub 指引验证域名并绑定 `memora.jyonn.space`，再将 DNSPod 原主域 A 记录替换成指向该账号 Pages 默认域的 CNAME；不要指向猜测的账号或仓库名。`api.memora` 的 A 记录与 Pages CNAME 分开配置。
3. 从站外分别验收两个 HTTPS 域名，再从家属管理页复制真实格式的合成邀请，走完确认、官网阅读和撤销。先验证 Pages 阅读路由，再启用 `WEB_INVITE_READING`。不要自动转发旧主域的链接，也不要把来自旧主域的网址批量改写成公开入口。

在站外运行 `npm run check:domain-split`，核对 DNSPod 每台权威服务器上的主域 CNAME 和 API A 记录、Pages 首页证书、后端健康状态，以及 API 是否只放行配置的官网来源。该命令不写 DNS、不登录、不发送邮件；任何一项未通过都会返回非零。不要用通过的 DNS 检查代替实际收件、试用和离线恢复验收。

可先手动启动 `Publish Memora public pages`，勾选 `verify_opening_only`，只检查不发布。该模式与正式互动发布共用同一门槛：除双域检查外，还核对正式隐私说明、匿名访问管理目录和私密图片被拒绝，以及写入端点的来源预检。它只发送读取和 `OPTIONS` 请求，不会发邮件、登录、创建或撤销邀请。启用互动版后，每次发布都会先通过同一检查；任一项失败会停止在上传前并保留已发布版本。筹备版本可独立发布，不需要打开 API。真人试用、真实收件、备份恢复和友间批准仍不能用这项检查替代。

互动版还要求本次发布的确切提交已通过 `Memora release checks` 的全部任务。GitHub 的独立 Linux 环境用临时证书验证实际 Nginx 配置，用临时密钥与合成 SQLite 库验证 `age` 加密和还原，并用 Chromium、WebKit 和 Chromium 模拟移动弱网回归核心流程。测试不连接腾讯云，不读取线上密钥或真实家庭资料，不能代替实际异地备份恢复及手机真机验收。筹备版和只读核查不受此工作流阻塞。

Chromium 另在分开的 HTTPS 测试子域 `memora.test` 和 `api.memora.test` 运行官网流程。两者只映射到本机，浏览器只接受本次生成的测试证书公钥。用实际浏览器核对登录和访客凭证为 API 独有的 Secure、HttpOnly、SameSite=Lax Cookie，官网请求不带这些凭证，退出登录和清除共享设备后凭证失效。这不验证正式 DNS、正式证书、真实收件或真实友间账号。

参见 [GitHub Pages 自定义域名](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site) 和 [GitHub Actions 发布来源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。
