'use strict';
// Independent from documents/history/editor-drafts. Only this directory is managed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
class RecoveryStore {
  constructor(root, options = {}) {
    this.root = root;
    this.limits = {total:3e9, owner:5e8, document:2e8, html:80*1024*1024, points:20,
      age:7*86400000, interval:600000, free:1e10, ...options};
    this.now = options.now || Date.now;
  }
  file(name) {
    if (!/^[a-f0-9]{64}\.(?:meta\.json|\d+-[a-f0-9]+\.json)$/.test(name)) fail(400, '恢复记录标识无效');
    return path.join(this.root, name);
  }
  atomic(name, text) {
    const target=this.file(name), temp=target+'.tmp-'+crypto.randomBytes(8).toString('hex');
    let fd;
    try {
      fd=fs.openSync(temp, 'wx', 0o600); fs.writeFileSync(fd,text); fs.fsyncSync(fd); fs.closeSync(fd); fd=null;
      fs.renameSync(temp,target);
    } finally {
      if(fd!==null&&fd!==undefined) fs.closeSync(fd);
      if(fs.existsSync(temp)) fs.unlinkSync(temp);
    }
  }
  metas() {
    if(!fs.existsSync(this.root)) return [];
    return fs.readdirSync(this.root).filter(n=>/^[a-f0-9]{64}\.meta\.json$/.test(n)).map(n=>{
      // Fail closed if metadata is damaged, rather than silently overwriting hidden recovery data.
      const m=JSON.parse(fs.readFileSync(this.file(n),'utf8'));
      if(!Array.isArray(m.points)||!m.points.length||m.id+'.meta.json'!==n) fail(503,'恢复索引需要维护，请先保留本地备份');
      return m;
    });
  }
  summary(m) {
    return {id:m.id, key:m.key, docId:m.docId, title:m.title, templateKey:m.templateKey,
      baseRevision:m.baseRevision, updatedAt:m.updatedAt, resolved:!!m.resolved,
      sequence:m.sequence, points:m.points.map(p=>({file:p.file, hash:p.hash, at:p.at, bytes:p.bytes, sequence:p.sequence,baseRevision:p.baseRevision??m.baseRevision}))};
  }
  list(owner, key) {
    return this.metas().filter(m=>m.owner===owner&&(!key||m.key===key)).sort((a,b)=>b.updatedAt-a.updatedAt).map(m=>this.summary(m));
  }
  find(owner,id) {
    if(!/^[a-f0-9]{64}$/.test(id)) fail(404,'恢复记录不存在');
    const name=id+'.meta.json';
    if(!fs.existsSync(this.file(name))) fail(404,'恢复记录不存在');
    const m=JSON.parse(fs.readFileSync(this.file(name),'utf8'));
    if(m.owner!==owner) fail(404,'恢复记录不存在');
    return m;
  }
  get(owner,id,point) {
    const m=this.find(owner,id), p=point?m.points.find(p=>p.file===point):m.points[0];
    if(!p) fail(404,'恢复点不存在');
    return {...JSON.parse(fs.readFileSync(this.file(p.file),'utf8')), id:m.id, key:m.key};
  }
  removePoint(m,index) {
    const [p]=m.points.splice(index,1);
    if(m.points.length) this.atomic(m.id+'.meta.json',JSON.stringify(m));
    else fs.unlinkSync(this.file(m.id+'.meta.json'));
    if(fs.existsSync(this.file(p.file))) fs.unlinkSync(this.file(p.file));
  }
  cleanup() {
    const now=this.now();
    for(const m of this.metas()) for(let i=m.points.length-1;i>=0;i--) {
      if((i>0||m.resolved)&&now-m.points[i].at>this.limits.age) this.removePoint(m,i);
    }
  }
  // Serial synchronous commit: quota check + blob + atomic pointer. The previous latest
  // is retained until the new pointer is committed; failed saves cannot erase it.
  save(owner,input) {
    const now=this.now(), docId=String(input.docId||''), key=docId?'doc:'+docId:String(input.key||'');
    if(!owner||key.length>220||(!docId&&!/^new:[a-zA-Z0-9_-]{12,100}$/.test(key))||!/^[-a-zA-Z0-9_]{12,100}$/.test(input.clientId||'')) fail(400,'恢复标识无效');
    const html=String(input.html||'');
    if(!html.trim()||!/<[^>]+>/.test(html)) fail(400,'空白内容不能覆盖恢复副本');
    if(Buffer.byteLength(html)>this.limits.html) fail(413,'文件过大，请下载 JSON 备份');
    if(!Number.isSafeInteger(input.baseRevision)||input.baseRevision<0||!Number.isSafeInteger(input.sequence)||input.sequence<0) fail(400,'恢复版本无效');
    const requestId=input.requestId;
    if(requestId!==undefined&&!/^[a-f0-9]{32}$/.test(requestId)) fail(400,'备份请求标识无效');
    const digest=hash(html);
    const operation=requestId?{id:requestId,signature:hash(JSON.stringify([input.sequence,input.baseRevision,digest,
      String(input.templateKey||'standard-sipoc'),Number(input.version)||1,String(input.title||'未命名文件').slice(0,200)]))}:null;
    fs.mkdirSync(this.root,{recursive:true,mode:0o700});
    const all=this.metas(), id=hash(JSON.stringify([owner,key,input.clientId]));
    let m=all.find(m=>m.id===id);
    // A committed request can be retried after its response was lost. A different
    // body or an older operation must still fail CAS, even if it reuses this ID.
    if(operation&&m?.lastOperation?.id===operation.id) {
      if(m.lastOperation.signature!==operation.signature) fail(409,'备份请求内容已变化，请保留本地副本后检查恢复区');
      return this.summary(m);
    }
    if(m&&input.sequence!==m.sequence) fail(409,'恢复副本的版本已变化，请在恢复区核对；未覆盖现有内容');
    if(!m&&input.sequence!==0) fail(409,'恢复分支已变化，请重新打开恢复记录');
    if(m?.points[0].hash===digest && m.baseRevision===input.baseRevision) return this.summary(m);
    const sequence=(m?.sequence||0)+1, name=`${id}.${sequence}-${crypto.randomBytes(6).toString('hex')}.json`;
    const record={html,docId,baseRevision:input.baseRevision,templateKey:String(input.templateKey||'standard-sipoc'),version:Number(input.version)||1,
      title:String(input.title||'未命名文件').slice(0,200),at:now,sequence,hash:digest};
    const text=JSON.stringify(record), bytes=Buffer.byteLength(text);
    const point={file:name,bytes,at:now,sequence,hash:digest,baseRevision:input.baseRevision};
    // Expire only old checkpoints or explicitly acknowledged formal-save copies.
    for(const item of all) for(let i=item.points.length-1;i>=0;i--) {
      if((i>0||item.resolved)&&now-item.points[i].at>this.limits.age) this.removePoint(item,i);
    }
    m=all.find(m=>m.id===id&&m.points.length);
    const checkpoint=!!m&&(now-(m.checkpointAt||0)>=this.limits.interval||bytes<m.points[0].bytes*.4);
    const oldLatest=!checkpoint&&m?.points[0];
    const projected=(filter)=>all.filter(filter).reduce((s,item)=>s+item.points.reduce((t,p)=>t+p.bytes,0),0)+bytes-(oldLatest?.bytes||0)+8192;
    const usage=()=>({total:projected(()=>true),owner:projected(i=>i.owner===owner),document:projected(i=>i.owner===owner&&i.key===key)});
    // Reclaim oldest checkpoints in the constrained scope; never an unresolved latest.
    for(let loop=0;loop<100000;loop++) {
      const u=usage(), kind=['document','owner','total'].find(k=>u[k]>this.limits[k]);
      if(!kind) break;
      const choices=all.flatMap(item=>item.points.map((p,index)=>({item,p,index}))).filter(c=>
        (c.index>0 || (c.item.resolved&&c.item.id!==id)) &&
        (kind==='total'||(c.item.owner===owner&&(kind!=='document'||c.item.key===key))));
      choices.sort((a,b)=>a.p.at-b.p.at);
      if(!choices.length) fail(507,'自动恢复空间已满；最新未保存内容未被删除，请保留本地备份或下载 JSON');
      this.removePoint(choices[0].item,choices[0].index);
    }
    if(fs.statfsSync&&this.limits.free>0) {
      const disk=fs.statfsSync(this.root);
      if(disk.bavail*disk.bsize-bytes<this.limits.free) fail(507,'服务器剩余空间不足，云端备份暂停，请保留本地备份');
    }
    // Count all physical files too: metadata, failed-commit orphans, and unknown files.
    const physical=fs.readdirSync(this.root).reduce((s,n)=>{const f=path.join(this.root,n);const st=fs.lstatSync(f);return s+(st.isFile()?st.size:0);},0);
    if(physical+bytes-(oldLatest?.bytes||0)+8192>this.limits.total) fail(507,'恢复目录容量已满，请联系管理员；当前副本未被覆盖');
    const next={id,owner,key,docId,sequence,title:record.title,templateKey:record.templateKey,baseRevision:record.baseRevision,
      updatedAt:now,resolved:false,lastOperation:operation,checkpointAt:checkpoint?now:(m?.checkpointAt||now),points:[point,...(m?m.points.slice(checkpoint?0:1):[])]};
    const excess=next.points.splice(this.limits.points+1);
    this.atomic(name,text);
    try { this.atomic(id+'.meta.json',JSON.stringify(next)); }
    catch(e) { fs.unlinkSync(this.file(name)); throw e; }
    for(const p of [...excess,...(oldLatest?[oldLatest]:[])]) if(fs.existsSync(this.file(p.file))) fs.unlinkSync(this.file(p.file));
    return {...this.summary(next),capacityWarning:usage().total>this.limits.total*.8};
  }
  acknowledge(owner,id,digest,formalHtml) {
    const m=this.find(owner,id);
    if(m.points[0].hash!==digest||hash(formalHtml)!==digest) fail(409,'仍有未正式保存的修改，保留恢复副本');
    m.resolved=true;
    this.atomic(id+'.meta.json',JSON.stringify(m));
    return this.summary(m);
  }
}
module.exports={RecoveryStore,hash};
