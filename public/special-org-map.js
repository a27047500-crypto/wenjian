/* Shared node cards, connectors, pan and zoom for organization and department relationships. */
(() => {
    const svgNS = "http://www.w3.org/2000/svg";
    const nodeHeight = 52, columnGap = 15, levelStep = 116, rowStep = 65, inset = 20;
    function arrange(roots, compact, nodeWidth) {
        const nodes = [], edges = [];
        const widths = new Map();
        function leaves(node) {
            const value = Math.max(1, node.children.reduce((sum, child) => sum + leaves(child), 0));
            widths.set(node, value);
            return value;
        }
        roots.forEach(leaves);
        function add(node, x, y, parent) {
            const point = {node,x,y};
            nodes.push(point);
            if (parent) edges.push({parent,child:point});
            return point;
        }
        let row = 0;
        if (compact) {
            function visit(node, depth, parent) {
                const current = add(node, depth * 34, row++ * rowStep, parent);
                node.children.forEach(child => visit(child,depth+1,current));
            }
            roots.forEach(root => visit(root,0,null));
        } else {
            function branch(node, depth, start, parent) {
                const center = start + (widths.get(node) - 1) / 2;
                const point = add(node, center * (nodeWidth + columnGap), depth * levelStep, parent);
                let next = start;
                for (const child of node.children) {
                    branch(child, depth + 1, next, point);
                    next += widths.get(child);
                }
            }
            let firstColumn = 0;
            for (const root of roots) {
                branch(root, 0, firstColumn, null);
                firstColumn += widths.get(root) + 1;
            }
        }
        let minX = 0, maxX = 0, maxY = 0;
        for (const point of nodes) {
            minX = Math.min(minX,point.x); maxX = Math.max(maxX,point.x); maxY = Math.max(maxY,point.y);
        }
        for (const point of nodes) {point.x += inset-minX; point.y += inset;}
        return {nodes,edges,width:maxX-minX+nodeWidth+2*inset,height:maxY+nodeHeight+2*inset};
    }
    function connector(parent, child, compact, nodeWidth) {
        if (compact) {
            const x = parent.x+15, endY=child.y+nodeHeight/2;
            return `M ${x} ${parent.y+nodeHeight} V ${endY-7} Q ${x} ${endY} ${x+7} ${endY} H ${child.x}`;
        }
        const x1 = parent.x + nodeWidth / 2, x2 = child.x + nodeWidth / 2;
        const y1 = parent.y + nodeHeight, y2 = child.y, middle = (y1 + y2) / 2;
        if (x1 === x2) return `M ${x1} ${y1} V ${y2}`;
        const bend = Math.min(9, Math.abs(x2 - x1) / 2) * Math.sign(x2 - x1);
        return `M ${x1} ${y1} V ${middle-9} Q ${x1} ${middle} ${x1+bend} ${middle} H ${x2-bend} Q ${x2} ${middle} ${x2} ${middle+9} V ${y2}`;
    }
    function createRelationshipMap(viewport, roots, {describe, onSelect, label, state, department = false}) {
        const scrollArea = viewport.querySelector('.org-graph-paper'), scene = viewport.querySelector('.org-graph-scene');
        const keyOf = node => node.key ?? node.name;
        const buttons = new Map(), paths = new Map(), parents = new Map();
        const nodeWidth = department ? 212 : 148;
        const horizontal = arrange(roots,false,nodeWidth);
        let selected = state.selected, scale = 1, custom = state.scale || 0, graph, compact;
        let fitAll = !!state.fitAll, restoreScroll = true, lastWidth = 0, lastHeight = 0;
        function size() {
            if (!graph || !viewport.clientWidth) return;
            const widthRatio = (viewport.clientWidth-4)/graph.width;
            const heightRatio = (viewport.clientHeight-4)/graph.height;
            const fit = Math.min(1,widthRatio,heightRatio);
            const initial = department ? Math.max(1,Math.min(1.25,widthRatio,heightRatio)) : 1;
            scale = custom || (fitAll ? fit : initial);
            scene.style.transform = 'scale('+scale+')';
            scrollArea.style.width = Math.ceil(graph.width*scale)+'px';
            scrollArea.style.height = Math.ceil(graph.height*scale)+'px';
            if (label) label.textContent = Math.round(scale*100)+'%';
        }
        function select(name) {
            selected = name;
            for (const [key,button] of buttons) if (!department) button.setAttribute('aria-pressed',String(key===name));
            const lineage = new Set();
            for (let n=name;parents.has(n);n=parents.get(n)) lineage.add(n);
            for (const [key,path] of paths) path.classList.toggle('org-line-selected',lineage.has(key));
        }
        function draw() {
            if (!viewport.clientWidth || !viewport.clientHeight) return;
            if (lastWidth===viewport.clientWidth && lastHeight===viewport.clientHeight) return;
            lastWidth=viewport.clientWidth;
            lastHeight=viewport.clientHeight;
            const nextCompact = department && lastWidth < 500;
            if (compact === nextCompact && graph) {size();return;}
            compact=nextCompact;
            graph=compact ? arrange(roots,true,nodeWidth) : horizontal;
            viewport.style.setProperty('--org-natural-height',graph.height+48+'px');
            buttons.clear();paths.clear();parents.clear();
            scene.replaceChildren();
            scene.style.setProperty('--org-node-width',nodeWidth+'px');
            scene.style.width=graph.width+'px';scene.style.height=graph.height+'px';
            const svg=document.createElementNS(svgNS,'svg');
            svg.setAttribute('class','org-graph-lines');svg.setAttribute('aria-hidden','true');
            svg.setAttribute('viewBox',`0 0 ${graph.width} ${graph.height}`);
            scene.append(svg);
            for (const {parent,child} of graph.edges) {
                const path=document.createElementNS(svgNS,'path');
                path.setAttribute('d',connector(parent,child,compact,nodeWidth)); svg.append(path);
                paths.set(keyOf(child.node),path);parents.set(keyOf(child.node),keyOf(parent.node));
            }
            for (const {node,x,y} of graph.nodes) {
                const details=describe(node), key=keyOf(node);
                const card=document.createElement(details.actionable===false ? 'div' : 'button');
                if (card.tagName==='BUTTON') card.type='button';
                else card.setAttribute('role','group');
                card.className='org-map-node';
                card.dataset.graphNode=key;
                if (details.data) Object.assign(card.dataset,details.data);
                card.classList.toggle('org-root',!parents.has(key));
                card.style.left=x+'px';card.style.top=y+'px';
                const icon=document.createElementNS(svgNS,'svg');
                icon.setAttribute('class','board-icon');
                icon.setAttribute('aria-hidden','true');
                const use=document.createElementNS(svgNS,'use');
                use.setAttribute('href','#'+details.symbol);
                icon.append(use);
                const copy=document.createElement('span');
                copy.className='org-node-copy';
                const title=document.createElement('strong');
                title.textContent=node.name;
                copy.append(title);
                if (details.subtitle) {
                    const subtitle=document.createElement('small');
                    subtitle.textContent=details.subtitle;
                    copy.append(subtitle);
                }
                card.append(icon,copy);
                card.title=node.name+' · '+details.info;
                card.setAttribute('aria-label',node.name+'，'+details.info+(details.actionable===false ? '' : '，查看详情'));
                if (details.actionable!==false) card.onclick=()=>onSelect(node);
                scene.append(card);buttons.set(key,card);
            }
            size();select(selected);
            if (restoreScroll) {
                if (department || state.graphX == null) centerRoot();
                else viewport.scrollTo(state.graphX||0,state.graphY||0);
                restoreScroll=false;
            }
        }
        function centerRoot() {
            const root=graph?.nodes[0];
            if (root) viewport.scrollTo((root.x+nodeWidth/2)*scale-viewport.clientWidth/2,0);
        }
        function reset() {
            custom=1;
            fitAll=false;
            size();
            centerRoot();
        }
        function zoom(delta) {
            const oldScale=scale;
            const x=viewport.scrollLeft+viewport.clientWidth/2, y=viewport.scrollTop+viewport.clientHeight/2;
            fitAll=delta===0;
            custom=fitAll ? 0 : Math.min(department ? 3 : 2.5, Math.max(department ? .2 : .35,Math.round((scale+delta)*100)/100));
            size();
            if (delta===0) viewport.scrollTo(0,0);
            else viewport.scrollTo(x*scale/oldScale-viewport.clientWidth/2,y*scale/oldScale-viewport.clientHeight/2);
        }
        let pan;
        viewport.onpointerdown=e=>{
            if (e.pointerType!=='mouse'||e.button!==0||e.target.closest('button')) return;
            pan={x:e.clientX,y:e.clientY,left:viewport.scrollLeft,top:viewport.scrollTop,screenScale:(window.PlatformDisplay?.layoutScale() || 1)};
            viewport.setPointerCapture(e.pointerId);
        };
        viewport.onpointermove=e=>{
            if(pan) viewport.scrollTo(pan.left+(pan.x-e.clientX)/pan.screenScale,pan.top+(pan.y-e.clientY)/pan.screenScale);
        };
        viewport.onlostpointercapture=()=>{pan=null;};
        function wheel(event) {
            if (!event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            zoom(event.deltaY>0 ? -.1 : .1);
        }
        if (department) viewport.addEventListener('wheel',wheel,{passive:false});
        const observer=new ResizeObserver(draw);observer.observe(viewport);draw();
        return {select,zoom,reset,dispose() {
            observer.disconnect();
            viewport.onpointerdown=null;
            viewport.onpointermove=null;
            viewport.onlostpointercapture=null;
            viewport.removeEventListener('wheel',wheel);
        },snapshot:()=>({scale:custom,fitAll,graphX:viewport.scrollLeft,graphY:viewport.scrollTop})};
    }

    window.createOrganizationMap = function(viewport, roots, arch, onSelect, state) {
        const summary=new Map();
        for (const module of arch) {
            const value=summary.get(module.dept)||{modules:0,flows:0};
            value.modules++;value.flows+=(module.subs||[]).length;
            summary.set(module.dept,value);
        }
        return createRelationshipMap(viewport,roots,{state:state||{},onSelect:node=>onSelect(node.name),
            label:viewport.closest('.org-map-panel')?.querySelector('.org-map-controls output'),
            describe(node) {
                const dept=summary.get(node.name);
                return {symbol:node.isBizDept?'bi-building':'bi-organization',
                    info:node.isBizDept ? (dept?.modules||0)+' 个模块 · '+(dept?.flows||0)+' 个流程' : node.children.length+' 个直属节点'};
            }
        });
    };
    window.createDepartmentMap = function(viewport, department, modules, onSelect, label) {
        const branches=modules.map(module=>{
            const records=Array.isArray(module.subs) ? module.subs : [];
            return {key:JSON.stringify([module.id]),name:module.l1,kind:'module',mid:module.id,symbol:'bi-stack',
                subtitle:records.length+' 个流程',children:records.map(process=>({
                    key:JSON.stringify([module.id,process.id]),name:process.l2,kind:'process',mid:module.id,pid:process.id,
                    symbol:'bi-list',subtitle:(process.level||'L3')+' · '+(process.status === '已发布' ? '已批准' : process.status || '未开始'),children:[]
                }))};
        });
        const root={key:'department',name:department,kind:'department',symbol:'bi-building',
            subtitle:branches.length ? branches.length+' 个模块' : '暂无业务模块',children:branches};
        return createRelationshipMap(viewport,[root],{state:{},department:true,label,onSelect,
            describe(node) {
                const data={kind:node.kind};
                if (node.mid!=null) data.mid=node.mid;
                if (node.pid!=null) data.pid=node.pid;
                return {symbol:node.symbol,subtitle:node.subtitle,info:node.subtitle,actionable:node!==root,data};
            }
        });
    };
})();
