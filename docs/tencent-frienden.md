# 腾讯云部署与友间登录

这里记录念归所需的独立配置，不是已发布的部署。未写入外部 DNS、未修改云服务器和友间的应用注册。

## 腾讯云与 DNSPod

参考 Sermo 中已有的 Frienden 平行站点部署顺序：先确认目标资源，再增加自己的记录和证书；不改原站、邮箱解析或默认虚拟主机。中国大陆节点先核对 [腾讯云 ICP 备案与接入要求](https://cloud.tencent.com/document/product/243/45097)。

1. 确认念归的最终域名、目标实例所在地域、服务器和独立发布账户，不把 Sermo 的主机及 IP 默认当成念归的生产目标。DNSPod 先查该子域名下各线路的现有记录，确认无冲突后只增加念归子域的 A 记录；无确认的 IPv6 服务不添加 AAAA。记录精确的变更与回滚信息。
2. 使用独立系统用户 memora、发布目录 /srv/memora/current、数据目录 /var/lib/memora 和 root 可读的 /etc/memora/web.env。环境变量需包括 NODE_ENV=production、HOST=127.0.0.1、PORT=4173、正式的 APP_ORIGIN、DATABASE_PATH=/var/lib/memora/memora.sqlite 以及念归自己的邮件配置。Node 至少为 24，确认 systemd ExecStart 指向正确的安装路径。
3. 先以 http 站点的 ACME 路径完成证书签发，再启用 [独立虚拟主机](../ops/tencent/memora.nginx.conf)；使用 [systemd 模板](../ops/tencent/memora.service) 管理念归进程。检查配置、验证域名解析和 HTTPS，再开入口。Node 端口只监听环回；确认代理覆盖 X-Real-IP 后才能开启 TRUST_PROXY。不要为申请证书而关掉友间的服务。
4. 发布之前走 [上线检查](launch.md)。回滚先切回上一个发布目录，保留当前数据库及撤销记录；如果需撤销 DNS，只变更本次新增的念归记录。

## 友间（Sermo/Frienden）

念归实现的是友间现有的公开客户端授权码流程，使用 S256 PKCE 和一次性的浏览器会话。不复制其他产品的 Client ID 或凭据。提交一个新的念归客户端，授权范围只选 email，明确批准念归的精确回调：正式 APP_ORIGIN 加 /auth/frienden/callback。若联调需要本机回调，使用独立的测试客户端和明确批准的环回地址，不把生产回调替换成 localhost。

批准后，在念归自己的运行环境配置 FRIENDEN_CLIENT_ID，重启服务才会出现「使用友间登录」。念归只接受已验证邮箱与稳定的友间账号标识，不申请头像、昵称、电话、聊天或通讯录。友间令牌仅用于服务端读取身份，随后尝试撤销；不保存令牌。已有邮箱账号必须先用邮箱验证码登录，再从「我的空间」主动绑定，系统不自动合并。

本地测试用独立模拟端点验证了回调和账户边界，不能替代线上同意页。正式测试需使用批准的念归客户端及测试账号，分别验证拒绝授权、已验证邮箱、同邮箱已有账号绑定和邀请访客免登录访问。
