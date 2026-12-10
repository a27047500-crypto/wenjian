# 原件加密补充备份

本目录保存本次公开快照中 19 份内容经过脱敏的业务原件备份。数据先在本地加密，再将完整 GPG 密文按编号切成 8 片。完整密文共 59,443,382 字节。加密方式为 OpenPGP 对称 AES-256，使用迭代 S2K SHA-256。恢复口令由备份持有人单独保管。

## 拼接与恢复

请在此目录操作，先逐片校验，再按编号拼接。以下命令适用于 macOS 和安装了 shasum 的 Linux 环境。

```sh
umask 077
shasum -a 256 -c SHA256SUMS &&
cat originals.gpg.part-* > originals.gpg &&
printf '%s  %s\n' '83f18f895924a5c1f38b76d1f014b9855b86ec2e111d00c2079ca912f59e83d6' originals.gpg | shasum -a 256 -c -
```

以上校验全部成功后，使用已单独保存的解密凭据通过 GPG 界面解密。恢复至新目录，检查原件后再用于还原。

```sh
mkdir -m 700 recovered &&
gpg --output recovered/business-originals.tar.gz --decrypt originals.gpg &&
tar -tf recovered/business-originals.tar.gz &&
tar -xf recovered/business-originals.tar.gz -C recovered
```

整包 SHA-256 为 `83f18f895924a5c1f38b76d1f014b9855b86ec2e111d00c2079ca912f59e83d6`。
