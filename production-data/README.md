# 文件平台正式数据快照

分卷按编号排列，各分卷的 SHA-256 位于 `SHA256SUMS`，整包摘要、长度和分卷顺序位于 `parts.json`。恢复需要 Python 3、tar 和 zstd。以下命令在本目录执行，写入全新的 `restored/` 目录：

```sh
python3 - <<'PY'
from pathlib import Path
import hashlib, json
catalog = json.loads(Path('parts.json').read_text())
digest = hashlib.sha256()
with open(catalog['file'], 'xb') as archive:
    for part in catalog['parts']:
        block = Path(part['name']).read_bytes()
        if len(block) != part['size'] or hashlib.sha256(block).hexdigest() != part['sha256']:
            raise SystemExit('分卷校验失败 ' + part['name'])
        archive.write(block)
        digest.update(block)
if digest.hexdigest() != catalog['sha256']:
    raise SystemExit('整包校验失败')
PY
mkdir -m 700 restored
zstd -dc file-data.tar.zst | tar -xf - -C restored
```

账号口令、第三方服务凭据和会话需另行配置。公开备份的清理范围见同目录快照说明。

主包解开后的 `data/` 内包含 4,766 份公开数据文件。以下补充包再提供两份已去除联系方式的文档文本，按源文件可对应 4,768 份生产记录。恢复时在同一目录执行：

```sh
tar -xzf files-redacted-text-supplement.tar.gz -C restored
```

原件内容受脱敏影响的共有 19 份。其加密补充备份和解密步骤位于 `protected-originals/`。密钥单独保管，仓库公开提供已脱敏的数据。扫描覆盖可提取的正文、配置、Office XML、PDF 文字和常见二进制字符串，图片中文字未全面 OCR。
