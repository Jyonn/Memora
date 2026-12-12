# 腾讯云部署与友间登录

## 正式部署（2026-12-12）

正式入口为 [GitHub Pages 官网](https://memora.jyonn.space/) 和 [腾讯云 API](https://api.memora.jyonn.space/healthz)，参见[首发核对](acceptance.md)。运行方式为专属 Node.js 24、每版独立的 `node_modules` 和 `memora` 服务账号，由 systemd 管理，非 Python WSGI 应用。正式配置为仅友间登录、单副本和人工处理反馈。下方试用记录及邮件、备份配置不代表当前运行状态。

**这台实例的 443 已由 Nginx stream 占用**。重建站点时先确认入口按 SNI 将默认流量送到 `127.0.0.1:8443` 且发送 PROXY protocol，HTTP 层仅信任环回转发的真实 IP。不能把独立站点模板的 `listen 443 ssl;` 原样装到这台机器。线上 `/etc/nginx/sites-enabled/memora.conf` 指向 `/etc/nginx/sites-available/memora-stream.conf`，由候选包中的通用模板这样渲染：

    sed -e 's/MEMORA_DOMAIN/api.memora.jyonn.space/g' -e 's/listen 443 ssl;/listen 127.0.0.1:8443 ssl proxy_protocol;/' ops/tencent/memora.nginx.conf

核对输出再安装，不修改共享入口。代理后端为 `127.0.0.1:4173`。除 `nginx -t` 和平滑重载外，须验证实际对外 443 的 SNI、证书及 `Memora-Release`，仅配置语法通过不足以证明成功监听。首签使用 `/var/lib/memora-acme`，续期检查使用 `certbot renew --cert-name api.memora.jyonn.space --dry-run --no-directory-hooks`。

## 早期部署记录

**域名变更：** 新的腾讯云入口是 `api.memora.jyonn.space`，官网 `memora.jyonn.space` 留给 GitHub Pages。以下旧解析和联调记录只描述切换前的状态；申请正式证书或注册友间回调请以 [域名分工与切换顺序](domain-split.md) 为准。

封闭试用域名为 `memora.jyonn.space`。2026-12-12 新增了 DNSPod 默认线路的 A 记录（TTL 600 秒），两台权威服务器均返回目标腾讯云实例地址。已在广州实例的私有目录验收，未启用念归的公网虚拟主机或签发证书，未修改共享 Nginx 配置和友间应用注册。解析生效不代表网站上线。

同日预部署 `39390903df2ac036167823b3e88e4aa24563b438`：在服务器核对发布包 SHA-256 `1e10943c79f809393c64cc3cad5480947acb57c2bc2d37014853298430de1aaf`，安装 Linux 生产依赖，建立独立 `memora` 用户、Node 24.24.0 和发布目录，验证服务账号可读取程序并加载生产依赖。`memora.service` 已加载但未启用、未启动；没有正式环境文件或数据库，没有改动 Nginx。下次发布应保留已就绪的基础目录，以新的提交哈希建立独立发布目录，不覆盖已有包。公网放行仍取决于备案接入确认、正式运行与发件配置和下方验收。

## 腾讯云与 DNSPod

参考 Sermo 中已有的 Frienden 平行站点部署顺序：先确认目标资源，再增加自己的记录和证书；不改原站、邮箱解析或默认虚拟主机。中国大陆节点先核对 [腾讯云 ICP 备案与接入要求](https://cloud.tencent.com/document/product/243/45097)。

1. 启用公网前核对备案接入、独立发布账户及域名当前解析。不要更改其他站点的记录；无确认的 IPv6 服务不添加 AAAA。正式域名变更和回滚以 [域名分工与切换顺序](domain-split.md) 为准，不复用上方历史记录。
2. 使用独立系统用户 memora、发布目录 /srv/memora/current、数据目录 /var/lib/memora 和仅 root 可读的 /etc/memora/web.env。环境变量需包括 NODE_ENV=production、HOST=127.0.0.1、PORT=4173、当前站点的 APP_ORIGIN、独立的 DATABASE_PATH、明确的 RELEASE_STAGE 以及念归自己的邮件配置。优先部署封闭试用并设定负责人白名单。为念归在 /opt/memora/node 使用独立 Node 24，不切换共享服务器的默认 Node。服务启动前会校验配置和数据库权限。
3. 按下节先签发证书，再启用 [独立虚拟主机](../ops/tencent/memora.nginx.conf)；使用 [systemd 模板](../ops/tencent/memora.service) 管理念归进程。Node 只监听环回；确认代理覆盖 `X-Real-IP` 后才能启用 `TRUST_PROXY`。
4. 发布之前走 [上线检查](launch.md)。回滚应用时保留当前数据库及撤销记录，并核对候选版本认识当前删除规则。开始使用后台删除后，不得直接回滚到不识别 `deleted_at` 的旧版，否则待清理空间可能重新出现。若没有兼容版本，请先停止对外服务并修复。撤销 DNS 时只变更本次新增的念归记录。

首次放行前或交接时，可运行 `npm run check:tencent-launch`（需要既有 `tencent` 登录别名和只读检查所需的管理员权限）。它只列出运行环境、正式配置文件权限、证书名称与剩余有效期、服务与定时器状态，不显示配置值、不启停服务、不发送邮件。任何基础项未满足返回 1；未能运行检查（例如连接失败）返回非零。文件存在不等于内容正确，证书文件检查不等于站外 HTTPS 正常；备案接入、真实邮件、离线恢复和家属真机试用仍须独立验收。

可在装有 Nginx、OpenSSL 和 Node 24 的 Linux 验收环境中执行 `NGINX=/usr/sbin/nginx npm run test:proxy`。它对两份模板分别运行 `nginx -t`，启动隔离进程验收：签发阶段只响应验证文件，正式模板用临时证书走试用流程。两者都仅占用环回随机端口，不重载现有站点，也不替代正式域名上的外网验收。

### 首次签发 API 证书

1. 确认备案接入及运营要求，再从站外核对 `api.memora.jyonn.space` 的 A 记录指向目标实例、80 端口可达。官网的 CNAME 和证书由 Pages 处理，不在腾讯云上为官网申请证书。这里使用 [Let's Encrypt HTTP-01](https://letsencrypt.org/docs/challenge-types/#http-01-challenge) 与 [Certbot webroot](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot)，不需停用或把友间切换到独立验证服务器。
2. 用 `sudo install -d -o root -g root -m 0755 /var/lib/memora-acme/.well-known/acme-challenge` 建立独立验证目录，不放应用或数据库。取已验证提交中的 [临时 Nginx 配置](../ops/tencent/memora-acme.nginx.conf)，仅把它启用为念归的 `sites-enabled/memora.conf`；确认没有重复的念归虚拟主机。`sudo nginx -t` 通过、无重复站点警告后执行 `sudo systemctl reload nginx`。如检查失败，先移除或还原本次念归配置，不重载共享代理。
3. 在验证目录放一个临时测试文件。从站外请求同名 `http://api.memora.jyonn.space/.well-known/acme-challenge/…`，确认返回文件原文；请求 `/`、`/login`、`/auth/frienden/callback` 和不存在的验证文件均返回 `404` 且不跳转。删除测试文件后签发：`sudo certbot certonly --webroot --webroot-path /var/lib/memora-acme --cert-name api.memora.jyonn.space -d api.memora.jyonn.space`。证书账户联系方式由运营方确认，不写入仓库。
4. 正式运行配置齐备后，把同一个 `sites-enabled/memora.conf` 切到正式模板，替换 `MEMORA_DOMAIN` 并确认实际证书路径。不要同时启用两个同名站点。保留 `/var/lib/memora-acme` 供续期；如果旧演练配置曾使用 `/var/www/acme`，核对念归证书的续期设定也指向新目录，不改其他站点的续期配置。先用 `sudo nginx -t` 验证，再重载；失败时将念归恢复到临时配置，不动友间。用 `sudo certbot renew --cert-name api.memora.jyonn.space --dry-run` 验证续期，并确认实际续期后会安全重载 Nginx。拿到证书不等于开放登录，随后仍需完成邮件、备份恢复及友间真机验收。

独立账号启动演练时，运行时和发布包应位于服务账号可读但不可写的专用发布路径。不能放在操作员家目录或系统临时目录：`ProtectHome` 和 `PrivateTmp` 会把这些路径与运行进程隔开。保留这两层隔离，另为数据库设置仅服务账号可读写的目录。用合成数据检查启动前校验、数据库权限和服务停止后的临时数据清理，不要把验收配置接到公网。

在有 Git 的工作站以 `npm run package:release -- /path/to/memora.tar <完整提交哈希>` 生成最小发布包。命令只读取提交中的显式清单，输出提交和 SHA-256，拒绝覆盖现有包；不带本地数据库、`.env`、测试账号或验收入口。独立目录接收后先用 `sha256sum` 与可信来源的输出逐字核对，再解包并运行 `npm ci --omit=dev`。校验值保证传输一致，不能替代可信的发布来源。生产服务使用 `--production-only`，演练模式不会因部署漏配而启动。

运行 `npm run stage:tencent -- <完整提交哈希>` 可重复执行预部署。它通过既有 `tencent` SSH 别名连接，只接受已知的服务器主机密钥。远端核对归档哈希和提交，使用隔离目录安装依赖，以服务账号验证应用可加载，再放入 `/srv/memora/releases/<提交>`。已有候选且收据相同会重新验证，不覆盖内容；首次手动预部署留下的无收据目录也不会被覆盖。它不写 `/etc/memora`，不接触数据库，不切换 `/srv/memora/current`，不启用服务或修改 Nginx。正式放行依旧按 [上线检查](launch.md) 单独执行。

## 试用期间更新

以下命令只更新**已正常运行的封闭试用站**，不会完成首次上线、启用服务或修改 Nginx、DNS、邮件、白名单，也不适用于公开阶段。按预部署输出填入可信的完整提交和包 SHA-256：

    npm run rollout:tencent -- check FULL_COMMIT SHA256
    npm run rollout:tencent -- activate FULL_COMMIT SHA256

`check` 核对发布收据、已安装服务及定时器、原进程与正式配置一致、网站和备份指向同一份试用库、当前版本及本机 HTTPS。读配置由 systemd 以服务身份执行，不显示密钥或邮箱。`activate` 重新检查，要求先成功生成一份新加密快照，再切换发布目录并重启。成功须同时核对新版本进程、数据库及转发到念归的本机 HTTPS 健康检查。仍需从站外验证 HTTPS、实际登录，并观察告警。命令不证实异地副本已存在，也不发送测试邮件。

涉及库结构升级时，先完成旧库迁移演练，确认离线恢复可用、异地副本和维护时间，再给两条命令追加 `--allow-schema-upgrade`。升级失败后停止念归，保留当前数据库和新发布目录，不能自动切旧版，即便数据库版本号没有变。相同库版本的更新失败时，仅在旧版本通过当前数据库及配置检查后才重新启动旧版，无论哪种情况都不会拿旧快照覆盖当前数据。若命令中断，先核对当前发布目录、进程和数据库版本，不要直接重跑或启动旧程序。证书更新、服务模板变更、首次放行和公开阶段变更必须单独处理。

更新前核对本地备份过期天数至少比隐私页承诺少一天，为定时清理留出余量。新快照完成后再次核对备份保留期与加密接收公钥；若核对期间有变动，不切换服务。该检查不替代人工核对实际保留上限、所有异地副本和离线恢复。

## 发布包验证

部署前可执行 `npm run test:release -- <完整提交哈希>`，复现一次干净安装和环回启动。它只拿指定提交里的发布文件，临时安装生产依赖，用试用阶段和合成数据核对页面、资源、数据库权限和登录限制；不会发送邮件或测试真实 HTTPS 公网入口。结束后停止测试进程并清理临时目录。

追加 `--upgrade` 可重复演练旧库迁移。命令先用仓库里固定的旧版 SQLite 代码生成合成库，再由目标提交启动，核对旧库标识、原有会话、有效与已撤销邀请、照片和回忆审核状态。它只使用临时库，不读取工作区已有数据；正式升级仍需在变更前备份并确认候选版本读得懂上一版的数据结构。

新的启动、备份、恢复检查会拒绝高于自身支持范围的 SQLite `user_version`，以免旧程序在新库上写入。以后不向后兼容的迁移必须增加这个版本号；此机制无法让已经发出的旧版本认识版本门槛。特别是老于软删除的版本，不得用于回滚到任何包含 `deleted_at` 数据的数据库。

如需查看同一提交在云端的实际页面，在独立验收目录运行 `npm run rehearse`，只用 SSH 将远端 `127.0.0.1:4187` 转发到本机 `127.0.0.1:4187`，不要接入公网 Nginx。首页和示例可直接打开；管理流程只接收终端列出的合成邮箱，验证码只写入验收终端。不能公开空间、发送邮件或使用友间正式登录；重启即丢弃内存数据。离开验收会话时停止进程，此入口不用于正式试用。

需要不用终端即可自行验收时，可在同样隔离的环境运行 `npm run rehearse -- --browser-codes`。合成账号会显示在登录页，验证码只显示给本次请求的浏览器；另一浏览器不能靠复制验证码页网址获取。此入口拒绝生产模式、外部域名和持久数据库，验收脚本不包含在正式发布包内。

需要以浏览器重复核对预部署包时，可在预部署目录临时用 `createApp` 启动验收：仅监听环回，设 `development` 与 `rehearsal`，使用 `pilot`、内存数据库、本次随机密钥、`family@example.org` 合成名单及内存验证码，并将 `releaseCommit` 设为预部署收据中的提交。进程以念归专用账号运行并设置停止时限，不加载正式配置。通过 SSH 转发到同一环回端口后，运行 `node test/cloud-rehearsal.js http://127.0.0.1:PORT FULL_COMMIT`。检查会先核对版本与合成登录入口，再实际创建合成空间并验证照片、邀请、点灯、回忆审核和撤销。不输出验证码或邀请，不可用于正式站；完成后停止整个内存实例。

## 友间（Sermo/Frienden）

念归实现的是友间现有的公开客户端授权码流程，使用 S256 PKCE 和一次性的浏览器会话。不复制其他产品的 Client ID 或凭据。提交一个新的念归客户端，授权范围只选 email，明确批准念归的精确回调：正式 APP_ORIGIN 加 /auth/frienden/callback。若联调需要本机回调，使用独立的测试客户端和明确批准的环回地址，不把生产回调替换成 localhost。

在 [友间应用管理](https://frienden.jyonn.space/app/developer) 已登记客户端 `memora`，正式显示名为 `Memora·念归`，回调为 `https://api.memora.jyonn.space/auth/frienden/callback`，仅 `email` 权限。官网 `https://memora.jyonn.space` 不是 OAuth 回调。运行 `npm run check:frienden -- https://api.memora.jyonn.space memora` 可重新核对友间的公开元数据；它不发起用户授权，也不能证明真实用户已完成登录。

待正式 API 域名、HTTPS 与运行配置就绪，在念归自己的运行环境配置 `FRIENDEN_CLIENT_ID=memora`；不需要客户端密钥。启动后才会出现「使用友间登录」。念归只接受已验证邮箱与稳定的友间账号标识，不申请头像、昵称、电话、聊天或通讯录。友间令牌仅用于服务端读取身份，随后尝试撤销；不保存令牌。已有邮箱账号必须先用邮箱验证码登录，再从「我的空间」主动绑定，系统不自动合并。

API 上线并发布互动官网后，运行 `npm run check:frienden -- https://api.memora.jyonn.space memora --website=https://memora.jyonn.space`。除注册外，命令会核对官网指向正确的 API、匿名进入不会生成登录会话，回调缺少授权时会拒绝。它不会提交表单、发信或记录授权凭证，不能替代真人同意、拒绝和账号绑定的验收。

本地测试用独立模拟端点验证了回调和账户边界，不能替代线上同意页。正式测试需使用批准的念归客户端及测试账号，分别验证拒绝授权、已验证邮箱、同邮箱已有账号绑定和邀请访客免登录访问。

用户可从「我的纪念空间 → 登录方式」解除友间绑定。验证邮件只发往当前念归邮箱，验证码只适用于本次浏览器登录的解绑，不能用来登录。确认后保留纪念空间、已发邀请和当前登录，结束其他念归登录；之后仍可用邮箱登录，也可以主动重新绑定。验收时还需从同一邮箱实际收到一封解绑验证码。

代理不记录含授权码或邀请的请求地址。HTTP 的 OAuth 回调直接拒绝，不带着查询参数跳转；正常授权只用已注册的 HTTPS 回调。隔离 Nginx 回归使用合成参数验证两种入口和实际日志。生产如另加 CDN、负载均衡或监控代理，也不要将完整回调 URL 收进日志。
