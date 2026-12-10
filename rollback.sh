#!/usr/bin/env bash
# 一键回退 wenjian-new-test 到上一版（20260501-layout-ui-164412）
# 使用：bash rollback.sh
set -e
SERVER="ubuntu@193.112.130.139"
PASS='yaoshen.+0/A'
OLD_RELEASE="/opt/wenjian-new/releases/20260501-layout-ui-164412"
ECO="/opt/wenjian-new/ecosystem.config.js"

echo "⚠️  即将回退 wenjian-new-test 到 $OLD_RELEASE"
read -p "确认？(y/N) " confirm
[[ "$confirm" == "y" ]] || { echo "取消"; exit 0; }

SSHPASS="$PASS" sshpass -e ssh -o PreferredAuthentications=password -o PubkeyAuthentication=no $SERVER "
    sudo sed -i 's|cwd: \"/opt/wenjian-new/releases/[^\"]*\"|cwd: \"$OLD_RELEASE\"|' $ECO <<< '$PASS'
    sudo -u ubuntu pm2 delete wenjian-new-test <<< '$PASS'
    sudo -u ubuntu pm2 start $ECO --only wenjian-new-test <<< '$PASS'
    sudo -u ubuntu pm2 save <<< '$PASS'
    sleep 2
    curl -s -o /dev/null -w 'health: %{http_code}\n' http://127.0.0.1:3181/api/health
    PID=\$(sudo ss -tlnp <<< '$PASS' 2>/dev/null | grep ':3181' | grep -oE 'pid=[0-9]+' | head -1 | cut -d= -f2)
    sudo readlink /proc/\$PID/cwd <<< '$PASS' 2>/dev/null
" 2>&1 | grep -v 'documentserver-flush\|sudoers.d\|already defined\|^  /'
echo "✓ 回退完成"
