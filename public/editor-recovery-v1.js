(function () {
    'use strict';
    const VERSION = '20261017-live-input-v1';
    const LOCAL_LIMIT = 250000000;
    const uuid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
    const context = () => window.getEditorRecoveryContext?.() || {};
    let started = false, db, clientId = uuid(), scope = '', sequence = 0, cloudId = '', cloudHash = '';
    let latest, baseline = '', cloudHtml = '', localHtml = '', dirty = false, paused = false;
    let localTimer, cloudTimer, firstDirty = 0, firstCloudDirty = 0, busy = false, captureBusy = false, captureAgain = false, cloudBlocked = false;
    let status, dialog, candidates = [], errorBackoff = 5000, localError = '', serverError = '', listError = '';
    let pendingUpload=null, branchEpoch=0, editSerial=0, listTicket=0, statusMessage='自动备份尚未启用', statusKind='ok', recoveryAvailable=false;
    const request = req => new Promise((resolve,reject) => {req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    function openDB() {
        return new Promise((resolve,reject) => {
            const r=indexedDB.open('wenjian-editor-recovery-v1',1);
            r.onupgradeneeded=()=>{r.result.createObjectStore('heads',{keyPath:'id'});r.result.createObjectStore('bodies',{keyPath:'id'});};
            r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
            r.onblocked=()=>reject(new Error('浏览器备份存储被占用'));
        });
    }
    async function heads() { return db ? request(db.transaction('heads').objectStore('heads').getAll()) : []; }
    async function body(id) { return request(db.transaction('bodies').objectStore('bodies').get(id)); }
    async function putLocal(record) {
        if(!db) throw new Error('浏览器备份不可用');
        // One read/write transaction serializes quota accounting across tabs.
        await new Promise((resolve,reject)=>{
            const tx=db.transaction(['heads','bodies'],'readwrite');
            tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error('本地备份空间不足'));tx.onerror=()=>{};
            const hs=tx.objectStore('heads'), bs=tx.objectStore('bodies');
            const r=hs.getAll();
            r.onsuccess=()=>{
                let used=0;
                for(const item of r.result) {
                    if(item.resolved&&Date.now()-item.at>7*86400000) {hs.delete(item.id);bs.delete(item.id);}
                    else if(item.id!==record.id) used+=item.bytes||0;
                }
                if(used+record.bytes>LOCAL_LIMIT) {tx.abort();return;}
                const {html,...head}=record;hs.put(head);bs.put(record);
            };
        });
    }
    async function api(path, options={}) {
        const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),15000);
        try {
            const r=await fetch('/api/editor-recovery'+path,{credentials:'include',cache:'no-store',...options,signal:controller.signal});
            const data=await r.json();
            if(!r.ok||!data.ok) {const e=new Error(data.error||'云端备份失败');e.status=r.status;throw e;}
            return data;
        } finally {clearTimeout(timer);}
    }
    function syncToolbar() {
        const disabled=!started, title='恢复区 · '+statusMessage, label='恢复区，'+statusMessage;
        document.querySelectorAll('[data-office-action="recovery"]').forEach(button=>{
            // Typing repeatedly reports the same pending status. Do not make
            // those reports dirty toolbar styles or replace live-region text.
            if(button.disabled!==disabled) button.disabled=disabled;
            if(button.dataset.recoveryState!==statusKind) button.dataset.recoveryState=statusKind;
            if(button.title!==title) button.title=title;
            if(button.getAttribute('aria-label')!==label) button.setAttribute('aria-label',label);
            if(button.getAttribute('aria-haspopup')!=='dialog') button.setAttribute('aria-haspopup','dialog');
        });
    }
    function setStatus(message, kind='ok') {
        statusMessage=message;statusKind=kind;syncToolbar();
        if(status){
            if(status.textContent!==message) status.textContent=message;
            if(status.dataset.state!==kind) status.dataset.state=kind;
        }
    }
    const localProtected=()=>!!latest&&latest.serial===editSerial&&latest.html===localHtml;
    const cloudProtected=()=>!!latest&&latest.serial===editSerial&&latest.html===cloudHtml;
    function displayStatus() {
        if(serverError||localError||listError) {
            const protectedText=localProtected()?'当前内容已本地备份；':cloudProtected()?'当前内容已云端备份；':'';
            setStatus(protectedText+[serverError,localError,listError].filter(Boolean).join('；'),'warning');return;
        }
        if(recoveryAvailable) {setStatus('发现未正式保存的副本，点击恢复区查看','warning');return;}
        if(!dirty) {setStatus('无未保存修改');return;}
        if(cloudProtected()) setStatus('云端已备份 · 正式保存仍需点击保存');
        else if(localProtected()) setStatus('本地已备份 · 等待同步云端','pending');
        else setStatus('修改尚未备份…','pending');
    }
    function htmlSnapshot() {
        const wrapper=document.getElementById('document-wrapper');
        if(!wrapper?.querySelector('.a4-page,.a4-page-landscape')) throw new Error('内容尚未加载完整，未覆盖备份');
        // Serialize live form properties without changing selection/focus in the editor.
        const clone=wrapper.cloneNode(true), originals=wrapper.querySelectorAll('select,input,textarea');
        clone.querySelectorAll('select,input,textarea').forEach((element,index)=>{
            const source=originals[index];
            if(element.tagName==='SELECT') Array.from(element.options).forEach((option,i)=>{if(source.options[i].selected) option.setAttribute('selected','selected');else option.removeAttribute('selected');});
            else if(element.tagName==='TEXTAREA') element.textContent=source.value;
            else if(!['file','password'].includes(element.type)) {
                element.setAttribute('value',source.value);
                if(['checkbox','radio'].includes(element.type)) element.toggleAttribute('checked',source.checked);
            }
        });
        return window.sanitizeHTML(clone.innerHTML);
    }
    function syncScope() {
        const c=context(), next=c.docId?'doc:'+c.docId:scope;
        if(next!==scope) {scope=next;newBranch();}
        return c;
    }
    function newBranch() {
        branchEpoch++;clientId=uuid();sequence=0;cloudId='';cloudHash='';cloudHtml='';localHtml='';latest=null;pendingUpload=null;
        cloudBlocked=false;serverError='';clearTimeout(cloudTimer);firstCloudDirty=0;errorBackoff=5000;
    }
    function completeCaptureWindow(epoch, serial) {
        // Never clear the deadline belonging to a newer edit or branch.
        if(epoch===branchEpoch&&serial===editSerial) firstDirty=0;
    }
    async function capture() {
        clearTimeout(localTimer);
        if(captureBusy) {captureAgain=true;return;}
        if(paused||!started||!context().canEdit) return;
        if(document.documentElement.dataset.paginationState==='running'||window.matchMedia('print').matches||document.querySelector('[data-pdf-grid-artifact]')) {
            localTimer=setTimeout(capture,400);return;
        }
        captureBusy=true;
        try {
            const c=syncScope(), epoch=branchEpoch, serial=editSerial, html=htmlSnapshot();
            // The synchronous snapshot has consumed this input window. Start a
            // fresh window for edits arriving while IndexedDB is awaited below;
            // otherwise an expired 5-second deadline resnapshots every new key.
            completeCaptureWindow(epoch,serial);
            dirty=html!==baseline;
            if(!dirty&&!latest) {completeCaptureWindow(epoch,serial);displayStatus();return;}
            if(html===latest?.html&&html===localHtml&&!localError) {latest.serial=serial;completeCaptureWindow(epoch,serial);displayStatus();return;}
            const nextBytes=new Blob([html]).size+2048;
            let preserveError;
            if(latest&&nextBytes<latest.bytes*.4) {
                try {await putLocal({...latest,id:latest.id+':before-delete:'+Date.now()});}
                catch(e) {preserveError=e;}
            }
            if(epoch!==branchEpoch) {captureAgain=true;return;}
            const record={...c,html,key:scope,clientId,sequence,serial,at:Date.now(),resolved:false,
                id:JSON.stringify([c.user,scope,clientId]),bytes:nextBytes};
            latest=record;
            try {if(preserveError) throw preserveError;await putLocal(record);if(epoch===branchEpoch){localHtml=html;localError='';}}
            catch(e) {if(epoch===branchEpoch)localError='本地备份失败，请下载备份：'+e.message;}
            if(epoch!==branchEpoch) {captureAgain=true;return;}
            completeCaptureWindow(epoch,serial);
            displayStatus();
            scheduleCloud();
        } catch(e) {localError=e.message;displayStatus();}
        finally {captureBusy=false;if(captureAgain){captureAgain=false;localTimer=setTimeout(capture,0);}}
    }
    function scheduleCloud() {
        if(cloudBlocked||paused) return;
        if(!firstCloudDirty) firstCloudDirty=Date.now();
        clearTimeout(cloudTimer);
        cloudTimer=setTimeout(upload,Math.max(0,Math.min(errorBackoff,30000-(Date.now()-firstCloudDirty))));
    }
    async function upload() {
        clearTimeout(cloudTimer);
        if(busy||paused||cloudBlocked||!context().canEdit||(!pendingUpload&&(!latest||latest.html===cloudHtml))) return;
        busy=true;
        // Keep the exact operation across failures, even if newer edits are queued.
        const sent=pendingUpload||(pendingUpload={...latest,sequence,requestId:uuid()});
        const epoch=branchEpoch;
        let confirmed=false;
        try {
            const data=await api('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sent)});
            // Do not apply a response from the old document after a formal save-as.
            if(epoch!==branchEpoch||sent.key!==scope||sent.clientId!==clientId) return;
            sequence=data.record.sequence;cloudId=data.record.id;cloudHash=data.record.points[0].hash;cloudHtml=sent.html;
            pendingUpload=null;confirmed=true;
            serverError=data.record.capacityWarning?'恢复空间接近上限，请通知管理员':'';
            errorBackoff=5000;firstCloudDirty=0;
        } catch(e) {
            if(epoch!==branchEpoch||sent.key!==scope||sent.clientId!==clientId||sent.baseRevision!==context().baseRevision) return;
            serverError=(e.status===409?'云端版本需核对，未覆盖副本：':'云端备份未完成：')+e.message;
            cloudBlocked=[400,401,403,409,413].includes(e.status);
            errorBackoff=Math.min(errorBackoff*2,120000);firstCloudDirty=0;
        } finally {
            busy=false;displayStatus();
            if((pendingUpload||(latest&&latest.html!==cloudHtml))&&!cloudBlocked&&!paused) {
                cloudTimer=setTimeout(upload,confirmed?0:errorBackoff);
            }
        }
    }
    function changed() {
        if(!started||paused||!context().canEdit) return;
        dirty=true;editSerial++;
        if(!firstDirty) firstDirty=Date.now();
        clearTimeout(localTimer);
        localTimer=setTimeout(capture,Math.max(0,Math.min(1000,5000-(Date.now()-firstDirty))));
        if(serverError||localError||listError) displayStatus();else setStatus('修改尚未备份…','pending');
    }
    function download(record) {
        const blob=new Blob([JSON.stringify({version:record.version||1,html:record.html,savedAt:new Date(record.at||Date.now()).toISOString()},null,2)],{type:'application/json'});
        const url=URL.createObjectURL(blob), a=document.createElement('a');
        a.href=url;a.download='文件恢复备份.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    }
    async function getRecord(item) { return item.local?body(item.id):(await api('/'+item.id+(item.point?'?point='+encodeURIComponent(item.point):''))).record; }
    async function showRecovery() {
        if(!started||!context().canEdit) return;
        const ticket=++listTicket, list=dialog.querySelector('#editor-recovery-list');list.textContent='正在读取恢复记录…';
        recoveryAvailable=false;displayStatus();
        if(!dialog.open) dialog.showModal();
        try {await refreshCandidates();} catch(e) {setStatus('恢复列表加载失败：'+e.message,'warning');}
        if(ticket!==listTicket) return;
        list.replaceChildren();displayStatus();
        if(!candidates.length) list.textContent='暂无可恢复记录。';
        for(const item of candidates) {
            const row=document.createElement('div');row.className='recovery-row';
            const text=document.createElement('span');text.textContent=`${item.local?'本地':'云端'} · ${new Date(item.at||item.updatedAt).toLocaleString()} · ${item.title||'未命名文件'}${item.resolved?'（已正式保存）':''}`;row.append(text);
            const restore=document.createElement('button');restore.textContent='恢复到编辑器';
            const incompatible=!!context().docId&&Number(item.baseRevision)!==Number(context().baseRevision);
            restore.disabled=incompatible;restore.title=incompatible?'正式版本已变化，请下载此副本后另存为新文件':'';
            restore.onclick=async()=>{
                restore.disabled=true;
                try {
                    const record=await getRecord(item);
                    if(!record?.html) throw new Error('恢复内容为空');
                    if(context().docId && (record.docId!==context().docId || Number(record.baseRevision)!==Number(context().baseRevision))) throw new Error('正式文件版本已变化，请下载此副本并另存为新文件');
                    if(dirty&&!confirm('当前也有未正式保存的修改。已备份后再恢复此记录？')) return;
                    if(dirty) {await capture();if(!localProtected()&&!cloudProtected()) throw new Error('当前修改尚未成功备份，请先下载当前备份');}
                    paused=true;
                    window.restoreAndUpgrade(record.html,record.version||1);
                    window.applyTemplateMode(record.templateKey||context().templateKey,{preserveToc:true,preserveLegacyContent:true});
                    // New branch: preserve the selected recovery point until the user formally saves.
                    newBranch();
                    await window.paginationV32?.paginate?.('restore');
                    dialog.close();
                } catch(e) {alert(e.message);}
                finally {paused=false;restore.disabled=incompatible;changed();}
            };
            const exportButton=document.createElement('button');exportButton.textContent='下载';exportButton.onclick=async()=>{try{download(await getRecord(item));}catch(e){alert(e.message);}};
            row.append(restore,exportButton);list.append(row);
        }
    }
    async function refreshCandidates() {
        const c=context();
        const allowed=i=>i.key===scope||(!c.docId&&!i.docId);
        const local=(await heads()).filter(i=>i.user===c.user&&allowed(i)).map(i=>({...i,local:true}));
        let remote=[];
        try {remote=(await api('')).items.filter(allowed).flatMap(i=>i.points.map((p,index)=>({...i,baseRevision:p.baseRevision??i.baseRevision,at:p.at,point:index?p.file:'',resolved:index?true:i.resolved})));listError='';}
        catch(e) {listError='云端恢复列表不可用：'+e.message;}
        candidates=[...local,...remote].sort((a,b)=>(b.at||b.updatedAt)-(a.at||a.updatedAt));
        return candidates;
    }
    function installUI() {
        const style=document.createElement('style');style.textContent=`
        [data-office-action="recovery"]{position:relative}
        [data-office-action="recovery"]::after{content:"";position:absolute;right:4px;top:4px;width:6px;height:6px;border-radius:50%;background:transparent;pointer-events:none}
        [data-office-action="recovery"][data-recovery-state="warning"]::after{background:#d3494e;box-shadow:0 0 0 2px #fff}
        [data-office-action="recovery"][data-recovery-state="pending"]::after{background:#c38b20;box-shadow:0 0 0 2px #fff}
        #editor-recovery-dialog{box-sizing:border-box;width:min(680px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:80vh;overflow:hidden;border:1px solid #dce0e6;border-radius:8px;padding:20px;color:#303744;background:#fff;font-size:13px;line-height:1.5;box-shadow:0 12px 40px #172b4d24}
        #editor-recovery-dialog[open]{display:flex;flex-direction:column}#editor-recovery-dialog>p,#editor-recovery-dialog .recovery-heading,#editor-recovery-dialog .recovery-footer{flex-shrink:0}
        #editor-recovery-dialog::backdrop{background:#172b4d30}#editor-recovery-dialog *{box-sizing:border-box}
        #editor-recovery-dialog h3{margin:0;font-size:16px;font-weight:600}#editor-recovery-dialog p{margin:8px 0 16px;color:#68727f;font-size:12px}
        #editor-recovery-dialog .recovery-heading,#editor-recovery-dialog .recovery-footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
        #editor-recovery-dialog .recovery-footer{justify-content:flex-end;margin-top:16px;flex-wrap:wrap}
        #editor-recovery-dialog button{font-family:inherit;font-size:12px;line-height:1.5;padding:6px 10px;border:1px solid #d5d9df;border-radius:4px;background:#fff;color:#303744;cursor:pointer;white-space:nowrap}
        #editor-recovery-dialog button:hover{background:#f4f5f7}#editor-recovery-dialog button:focus-visible{outline:2px solid #185abd;outline-offset:2px}
        #editor-recovery-dialog button:disabled{opacity:.45;cursor:not-allowed}
        #editor-recovery-dialog .recovery-close{border:0;padding:0 6px;font-size:20px;color:#68727f}
        #editor-recovery-detail{flex-shrink:0;max-height:20vh;overflow:auto;font-size:12px;line-height:1.6;background:#f5f7f9;border-radius:4px;padding:10px 12px;margin:14px 0;overflow-wrap:anywhere}
        #editor-recovery-detail[data-state=warning]{color:#a4262c;background:#fff4f3}
        #editor-recovery-list{min-height:0;max-height:42vh;overflow:auto;overscroll-behavior:contain}
        #editor-recovery-dialog .recovery-row{display:flex;gap:8px;align-items:center;border-bottom:1px solid #edf0f3;padding:12px 0}
        #editor-recovery-dialog .recovery-row span{flex:1;min-width:0;font-size:12px;overflow-wrap:anywhere}
        @media(max-width:520px){#editor-recovery-dialog .recovery-row{flex-wrap:wrap}#editor-recovery-dialog .recovery-row span{flex-basis:100%}}
        @media print{#editor-recovery-dialog,[data-office-action="recovery"]{display:none!important}}`;
        document.head.append(style);
        dialog=document.createElement('dialog');dialog.id='editor-recovery-dialog';dialog.className='no-print';dialog.setAttribute('aria-labelledby','editor-recovery-title');
        dialog.style.fontFamily=getComputedStyle(document.querySelector('[data-office-action="recovery"]')||document.body).fontFamily;
        const heading=document.createElement('div');heading.className='recovery-heading';
        const title=document.createElement('h3');title.id='editor-recovery-title';title.textContent='恢复区';
        const close=document.createElement('button');close.className='recovery-close';close.textContent='×';close.setAttribute('aria-label','关闭恢复区');close.onclick=()=>dialog.close();heading.append(title,close);
        status=document.createElement('div');status.id='editor-recovery-detail';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
        const tip=document.createElement('p');tip.textContent='自动备份不替代正式保存。恢复只更新当前编辑内容，不会覆盖服务器正式文件。';
        const list=document.createElement('div');list.id='editor-recovery-list';
        const footer=document.createElement('div');footer.className='recovery-footer';
        const exportButton=document.createElement('button');exportButton.id='editor-recovery-download';exportButton.textContent='下载当前备份';exportButton.onclick=()=>{try{download({...context(),html:htmlSnapshot()});}catch(e){setStatus(e.message,'warning');}};
        const retry=document.createElement('button');retry.id='editor-recovery-retry';retry.textContent='重试同步';
        retry.onclick=async()=>{
            retry.disabled=true;
            try {
                cloudBlocked=false;errorBackoff=5000;
                await capture();await upload();
                if(dialog.open) await showRecovery();
            } finally {retry.disabled=false;}
        };
        footer.append(exportButton,retry);dialog.append(heading,status,tip,list,footer);document.body.append(dialog);syncToolbar();
    }
    async function start() {
        const c=context();
        if(started||!c.ready||!c.canEdit||document.documentElement.classList.contains('pagination-v2-booting')) return;
        started=true;
        const url=new URL(location.href);
        let draftKey=url.searchParams.get('recoveryKey');
        if(!/^[-a-zA-Z0-9_]{12,100}$/.test(draftKey||'')) draftKey=uuid();
        scope=c.docId?'doc:'+c.docId:'new:'+draftKey;
        if(!c.docId) {url.searchParams.set('recoveryKey',draftKey);history.replaceState({},'',url);}
        // Each opening is an isolated edit branch; CAS protects even a duplicated tab.
        baseline=htmlSnapshot();installUI();setStatus('自动备份已启用');
        try {db=await openDB();} catch(e) {localError='本地备份不可用：'+e.message;}
        const wrapper=document.getElementById('document-wrapper');
        new MutationObserver(changed).observe(wrapper,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style','src','colspan','rowspan','data-fill-color']});
        wrapper.addEventListener('input',changed);wrapper.addEventListener('change',changed);
        document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden') capture();});
        window.addEventListener('pagehide',capture);
        window.addEventListener('beforeunload',event=>{if(dirty){capture();event.preventDefault();event.returnValue='';}});
        window.addEventListener('online',()=>{cloudBlocked=false;errorBackoff=5000;serverError='';capture().then(upload);});
        document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();window.saveDocumentToServer?.();}},true);
        document.addEventListener('editor-formal-saved',async event=>{
            const saved=event.detail, oldId=cloudId, oldHash=cloudHash, oldLatest=latest, oldCloudHtml=cloudHtml;
            baseline=saved.html;dirty=htmlSnapshot()!==baseline;
            scope=saved.docId?'doc:'+saved.docId:scope;newBranch();recoveryAvailable=false;
            displayStatus();if(dirty) changed();
            if(oldId&&oldCloudHtml===saved.html) api('/'+oldId+'/ack',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({docId:saved.docId,hash:oldHash})}).catch(()=>{});
            if(oldLatest?.html===saved.html) {try{await putLocal({...oldLatest,resolved:true});}catch{}}
        });
        if(htmlSnapshot()!==baseline) changed();
        await refreshCandidates();
        const unsaved=candidates.filter(i=>!i.resolved);
        if(unsaved.length) {
            // Compare bodies before prompting: a previous backup can match the formal document.
            let different=false;
            for(const item of unsaved.slice(0,12)) {try{if((await getRecord(item))?.html!==baseline){different=true;break;}}catch{}}
            if(different) recoveryAvailable=true;
        }
        displayStatus();
    }
    document.addEventListener('editor-toolbar-ready',syncToolbar);
    document.addEventListener('editor-formal-saved', () => { if (!started) start().catch(e => setStatus(e.message, 'warning')); });
    document.addEventListener('editor-visible',()=>start().catch(e=>{setStatus('自动备份启动失败：'+e.message,'warning');console.error(e);}));
    window.EditorRecovery=Object.freeze({version:VERSION,flush:async()=>{await capture();await upload();},open:showRecovery,
        state:()=>({started,dirty,localProtected:localProtected(),cloudProtected:cloudProtected(),cloudBlocked,sequence,scope,pending:!!pendingUpload})});
})();
