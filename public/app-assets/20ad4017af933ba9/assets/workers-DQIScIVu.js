import{E as e,M as t,N as n,P as r,V as i,Y as a,a as o,s,x as c,z as l}from"./styles-CwCqYPTW.js";import{a as u,d,i as f,n as p,t as m}from"./hooks.module-CkH7IRAB.js";import{t as h}from"./url--8UgQhnc.js";import"./actions-r7czYAyJ.js";var g=`
/*
 * The worker run's surfaces in Cori's chat (coere-actions.md 10.2, 10.6,
 * 10.7): the estimate card, the grid of worker cards and the merged table.
 * Cards share Cori's chat card look: a hairline, 16 px corners and the
 * surface. A working worker's picture carries the accent glow of the tab
 * it works in; reduced motion holds it still.
 */

.cw-card-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 16px 14px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-lg);
  background: var(--coere-surface);
  color: var(--coere-fg);
  font-family: var(--coere-font-sans);
}

.cw-title {
  margin: 0;
  color: var(--coere-fg);
  font-size: 14.5px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: -0.01em;
}

.cw-note {
  margin: 0;
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-sm);
  line-height: 1.5;
}

.cw-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.cw-counts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cw-count {
  min-width: 34px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-pill);
  background: var(--coere-chip);
  color: var(--coere-fg);
  font: inherit;
  font-size: var(--coere-text-xs);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.cw-count:hover {
  border-color: var(--coere-tint-line-strong);
  background: var(--coere-tint-hover);
}

/* The grid's header: the task, its progress and time, and Stop all. */
.cw-head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cw-head-text {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.cw-task {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cw-progress {
  display: flex;
  gap: 10px;
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-xs);
  font-variant-numeric: tabular-nums;
}

.cw-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(max(168px, calc((100% - 36px) / 4)), 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.cw-worker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 8px 8px 10px;
  border: 1px solid var(--coere-line);
  border-radius: var(--coere-radius-md);
  background: var(--coere-bg);
}

/* The preview at 16 by 10: a button, since a click focuses that worker's tab. */
.cw-shot {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  overflow: hidden;
  padding: 0;
  border: 0;
  border-radius: var(--coere-radius-sm);
  background: var(--coere-fill-quiet);
  cursor: pointer;
}

.cw-shot img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: top left;
  transition: opacity var(--coere-dur-base) var(--coere-ease);
}

.cw-shot:focus-visible,
.cw-count:focus-visible,
.cw-sort:focus-visible {
  outline: 2px solid var(--coere-focus);
  outline-offset: 2px;
}

/* The tab's glow, drawn round the picture while its worker works. */
.cw-shot.is-working::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  box-shadow:
    inset 0 0 0 1.5px color-mix(in srgb, var(--coere-accent) 85%, transparent),
    inset 0 0 14px color-mix(in srgb, var(--coere-accent) 55%, transparent);
  pointer-events: none;
  animation: cw-breathe 2.4s ease-in-out infinite alternate;
}

@keyframes cw-breathe {
  from {
    opacity: 0.55;
  }
  to {
    opacity: 0.85;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cw-shot.is-working::after {
    opacity: 0.7;
    animation: none;
  }
  .cw-shot img {
    transition: none;
  }
}

.cw-shot-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--coere-fg-subtle);
}

.cw-worker-line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  font-size: var(--coere-text-xs);
}

.cw-worker-name {
  flex: none;
  color: var(--coere-fg);
  font-size: var(--coere-text-sm);
  font-weight: 600;
}

.cw-status {
  overflow: hidden;
  color: var(--coere-accent-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cw-status.is-ended {
  color: var(--coere-fg-muted);
}

.cw-rows {
  flex: none;
  margin-left: auto;
  color: var(--coere-fg-muted);
  font-variant-numeric: tabular-nums;
}

.cw-step {
  overflow: hidden;
  color: var(--coere-fg-subtle);
  font-size: var(--coere-text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cw-worker .cw-actions {
  gap: 4px;
}

/* One column of compact rows in the corner chat and the popup, with 96 px pictures. */
.cw-grid.is-compact .cw-cards {
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}

.cw-grid.is-compact .cw-worker {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr);
  column-gap: 10px;
  row-gap: 2px;
  align-items: center;
}

.cw-grid.is-compact .cw-shot {
  grid-row: span 3;
  width: 96px;
}

.cw-ask {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin: 0;
  color: var(--coere-fg);
  font-size: var(--coere-text-sm);
}

.cw-live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
`,_=`
/*
 * The merged table of a worker run (coere-actions.md 10.7): sortable
 * columns, a Sources column of host links, and the export row under it.
 * The table scrolls sideways inside its card, never the chat.
 */

/*
 * The table is as wide as its columns need and at least the card's width.
 * Past the card it scrolls sideways inside it, never the chat, and a key
 * can scroll it once the box has focus.
 */
.cw-table-scroll {
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border-radius: var(--coere-radius-sm);
}

.cw-table-scroll:focus-visible {
  outline: 2px solid var(--coere-focus);
  outline-offset: 2px;
}

.cw-table {
  width: max-content;
  min-width: 100%;
  border-collapse: collapse;
  font-size: var(--coere-text-sm);
  line-height: 1.45;
}

.cw-table th {
  padding: 0;
  border-bottom: 1px solid var(--coere-line-strong);
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-xs);
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
}

.cw-sort {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 9px 20px 9px 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.cw-sort:hover {
  color: var(--coere-fg);
}

.cw-sort .coere-icon {
  width: 12px;
  height: 12px;
}

.cw-table td {
  padding: 11px 20px 11px 0;
  border-bottom: 1px solid var(--coere-line);
  color: var(--coere-fg);
  vertical-align: top;
}

.cw-table th:last-child .cw-sort,
.cw-table td:last-child {
  padding-right: 0;
}

/*
 * Each column's least and most width rides on the block in its cells,
 * since a browser sizes a column to its cells' blocks and ignores a cell's
 * own min and max width. Words wrap between words, never inside one.
 */
.cw-cell {
  display: block;
  min-width: 6rem;
  max-width: 16rem;
  overflow-wrap: break-word;
}

.cw-table td[data-kind='text'] .cw-cell,
.cw-table td[data-kind='place'] .cw-cell {
  min-width: 9rem;
}

.cw-table tbody td:first-child {
  font-weight: 500;
}

/* An address, a phone number or a number is never broken inside; the table scrolls sideways instead. */
.cw-table td[data-kind='url'] .cw-cell,
.cw-table td[data-kind='email'] .cw-cell,
.cw-table td[data-kind='phone'] .cw-cell,
.cw-table td[data-kind='number'] .cw-cell,
.cw-sources a {
  max-width: none;
  white-space: nowrap;
}

.cw-table td[data-kind='number'] {
  font-variant-numeric: tabular-nums;
}

.cw-table tbody tr:hover td {
  background: var(--coere-tint);
}

.cw-table tr:last-child td {
  border-bottom: 0;
}

.cw-table a {
  color: var(--coere-accent-text);
  text-decoration: none;
}

.cw-table a:hover {
  text-decoration: underline;
}

.cw-cell.cw-sources {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: none;
}

.cw-mark {
  display: inline-flex;
  margin-left: 4px;
  color: var(--coere-accent-text);
  vertical-align: -2px;
}

.cw-also {
  margin-left: 6px;
  padding: 0 6px;
  border-radius: var(--coere-radius-pill);
  background: var(--coere-badge-bg);
  color: var(--coere-badge-fg);
  font-size: var(--coere-text-2xs);
  font-variant-numeric: tabular-nums;
}

.cw-empty-cell {
  color: var(--coere-fg-subtle);
}
`,v=e=>`Spinning up ${e} workers to do this.`;function y(e,t,n,r){return`${e} workers, about ${t} minutes, about $${(n/1e6).toFixed(2)} with ${r}`}var b=`Start`,x=`Cancel`,S=`Stop all`,C=`Workers read many sites, so Chrome will ask for access to them. Coere gives it back when the task ends.`,w=`Chrome didn't allow it. I can work on this page alone instead.`,T=(e,t)=>`${e} of ${t} found`,E=`Merging results`,ee=e=>`Worker ${e}`,te=e=>`${e} ${e===1?`row`:`rows`}`;function D(e,t){return e===`reading`?t?`Reading ${t}`:`Reading`:O[e]}var O={searching:`Searching`,waiting:`Waiting for you`,taken_over:`You have control`,done:`Done`,stopped:`Stopped`,stuck:`Stuck`},k=`Export CSV`,A=`Copy`,j=`Copied`,M=`Sources`,N=`Results`,P=`Found on public pages. Check before you reach out.`;function F({estimate:e,model:n,onStart:r,onFewer:i,onCancel:s}){let[c,l]=f(!1),u=Array.from({length:Math.min(e.workers-1,9)},(t,n)=>e.workers-1-n);return a(`section`,{class:`cw-card-box cw-estimate`,"aria-label":v(e.workers),children:[a(`p`,{class:`cw-title`,children:y(e.workers,e.minutes,e.usdMicros,n)}),e.waitsForStart?a(d,{children:[a(`p`,{class:`cw-note`,children:C}),a(`div`,{class:`cw-actions`,children:[a(o,{variant:`primary`,size:`sm`,onClick:r,children:b}),u.length>0&&a(o,{size:`sm`,"aria-expanded":c,onClick:()=>l(!c),children:`Fewer workers`}),a(o,{variant:`quiet`,size:`sm`,onClick:s,children:x})]}),c&&a(`div`,{class:`cw-counts`,role:`group`,"aria-label":`Fewer workers`,children:u.map(e=>a(`button`,{type:`button`,class:`cw-count`,onClick:()=>i(e),children:e},e))})]}):a(`div`,{class:`cw-actions`,children:a(o,{size:`sm`,icon:a(t,{}),onClick:s,children:S})})]})}var I=new Set([`searching`,`reading`]),L=new Set([`done`,`stopped`,`stuck`]);function R({model:e,onFocus:t,onTakeOver:n,onStop:r}){let i=ee(e.worker),l=L.has(e.status);return a(`div`,{class:`cw-worker`,children:[a(`button`,{type:`button`,class:s(`cw-shot`,I.has(e.status)&&`is-working`),"aria-label":i,onClick:t,children:e.preview?a(`img`,{src:e.preview,alt:``,draggable:!1}):a(`span`,{class:`cw-shot-empty`,children:a(c,{size:18})})}),a(`div`,{class:`cw-worker-line`,children:[a(`span`,{class:`cw-worker-name`,children:i}),a(`span`,{class:s(`cw-status`,l&&`is-ended`),children:D(e.status,e.host)}),a(`span`,{class:`cw-rows`,children:te(e.rows)})]}),e.step!==``&&a(`div`,{class:`cw-step`,children:e.step}),!l&&a(`div`,{class:`cw-actions`,children:[e.status!==`taken_over`&&a(o,{variant:`quiet`,size:`sm`,"aria-label":`Take over, ${i}`,onClick:n,children:`Take over`}),a(o,{variant:`quiet`,size:`sm`,"aria-label":`Stop, ${i}`,onClick:r,children:`Stop`})]})]})}var z=1e4;function B(e){let t=Math.max(Math.floor(e/1e3),0),n=e=>String(e).padStart(2,`0`),r=Math.floor(t/3600),i=Math.floor(t%3600/60);return r>0?`${r}:${n(i)}:${n(t%60)}`:`${i}:${n(t%60)}`}function V(e,t){let[n,r]=f(e),i=m(0);return u(()=>{let n=i.current+t-Date.now(),a=()=>{i.current=Date.now(),r(e)};if(n<=0)return a();let o=setTimeout(a,n);return()=>clearTimeout(o)},[e,t]),n}function ne(e){let[t,n]=f(()=>Date.now());return u(()=>{if(!e)return;let t=setInterval(()=>n(Date.now()),1e3);return()=>clearInterval(t)},[e]),t}function H({model:e,compact:n,onStopAll:r,onWorker:i,onKeepGoing:c}){let l=e.status===`running`||e.status===`waiting`||e.status===`taken_over`,u=ne(l),d=e.merging?E:T(e.found,e.target),f=V(d,z);return a(`section`,{class:s(`cw-card-box`,`cw-grid`,n&&`is-compact`),"aria-label":e.task,children:[a(`div`,{class:`cw-head`,children:[a(`div`,{class:`cw-head-text`,children:[a(`p`,{class:`cw-title cw-task`,title:e.task,children:e.task}),a(`span`,{class:`cw-progress`,children:[a(`span`,{children:d}),a(`time`,{children:B(u-e.startedAt)})]})]}),l&&a(o,{size:`sm`,icon:a(t,{}),onClick:r,children:`Stop all`})]}),a(`span`,{class:`cw-live`,"aria-live":`polite`,children:f}),e.ask===`search_check`&&a(`p`,{class:`cw-ask`,role:`status`,children:`The search engine wants to check you're a person. Take over that tab, finish the check, then hand back.`}),e.ask===`costing_more`&&a(`p`,{class:`cw-ask`,role:`status`,children:[a(`span`,{children:`This is costing more than I thought. Keep going?`}),c&&a(o,{size:`sm`,variant:`primary`,onClick:c,children:`Keep going`})]}),a(`ul`,{class:`cw-cards`,children:e.workers.map(e=>a(`li`,{children:a(R,{model:e,onFocus:()=>i(e.worker,`focus`),onTakeOver:()=>i(e.worker,`take_over`),onStop:()=>i(e.worker,`stop`)})},e.worker))})]})}var U=e=>/^[=+\-@\t\r]/.test(e)?`'${e}`:e;function W(e){return[...new Set(Object.values(e.cells).flatMap(e=>e.sources))]}var G={k:1e3,m:1e6,mm:1e6,b:1e9,bn:1e9,thousand:1e3,million:1e6,billion:1e9};function K(e){let t=e.replace(/[$€£¥\s]/g,``),n=/^([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:(thousand|million|billion|bn|mm|k|m|b)(?![a-z]))?\+?(?:%|[a-z][a-z.]*)?$/i.exec(t);return n?Number(`${n[1]}${n[2].replace(/,/g,``)}${n[3]??``}`)*(n[4]?G[n[4].toLowerCase()]:1):null}function q(e,t,n){let r=e===``?null:K(e),i=t===``?null:K(t),a=(e,t)=>t===null?e===``?2:1:0,o=a(e,r)-a(t,i);return o!==0||r===null||i===null?o:n*(r-i)}function J(e,t,n){let r=n===`asc`?1:-1,i=e=>e.cells[t.name]?.value??``;return[...e].sort((e,n)=>{let a=i(e),o=i(n);return t.type===`number`?q(a,o,r):a===``||o===``?Number(a===``)-Number(o===``):t.type===`number`?r*(Number.parseFloat(a)-Number.parseFloat(o)):r*a.localeCompare(o,void 0,{sensitivity:`base`,numeric:!0})})}var Y=e=>U(e.replace(/[\t\r\n]+/g,` `).trim());function X(e){return[[...e.columns.map(e=>e.name),M],...e.rows.map(t=>[...e.columns.map(e=>t.cells[e.name]?.value??``),W(t).join(` `)])].map(e=>e.map(Y).join(`	`)).join(`
`)}var Z=e=>e.replace(/^https?:\/\/(www\.)?/i,``).replace(/\/+$/,``),Q=e=>h(/^https?:\/\//i.test(e)?e:`https://${e}`),$=e=>{try{return new URL(e).hostname.replace(/^www\./,``)}catch{return null}};function re(e,t,n){let r=e.split(`@`)[1]?.toLowerCase();return r?n.some(e=>{let n=t.cells[e.name]?.value,i=e.type===`url`&&n?Q(n):null,a=i?$(i):null;return a!==null&&(a===r||a.endsWith(`.${r}`)||r.endsWith(`.${a}`))}):!1}function ie({row:t,column:n,columns:r}){let i=t.cells[n.name];if(!i)return a(`td`,{class:`cw-empty-cell`,"data-kind":n.type});let o=n.type===`url`?Q(i.value):null;return a(`td`,{"data-kind":n.type,children:a(`span`,{class:`cw-cell`,children:[o?a(`a`,{href:o,target:`_blank`,rel:`noopener noreferrer`,children:Z(i.value)}):i.value,n.type===`email`&&re(i.value,t,r)&&a(`span`,{class:`cw-mark`,title:`On the company's own site`,children:a(e,{size:13,label:`On the company's own site`})}),i.alternatives.length>0&&a(`span`,{class:`cw-also`,title:`Also found: ${i.alternatives.join(`, `)}`,children:[`+`,i.alternatives.length]})]})})}function ae({row:e}){let t=new Map;for(let n of W(e)){let e=$(n),r=h(n);e&&r&&!t.has(e)&&t.set(e,r)}return a(`td`,{"data-kind":`sources`,children:a(`span`,{class:`cw-cell cw-sources`,children:[...t].map(([e,t])=>a(`a`,{href:t,target:`_blank`,rel:`noopener noreferrer`,children:e},e))})})}function oe({model:e,canSave:t,onExport:s,onSave:c}){let[u,d]=f(null),[m,h]=f(!1),[g,_]=f(!1),[v,y]=f(!1),b=p(()=>u?J(e.rows,u.column,u.dir):e.rows,[e.rows,u]),x=m?b:b.slice(0,25),S=e=>d(u?.column.name===e.name?{column:e,dir:u.dir===`asc`?`desc`:`asc`}:{column:e,dir:`asc`});return a(`section`,{class:`cw-card-box cw-result`,children:[a(`div`,{class:`cw-table-scroll`,tabIndex:0,role:`region`,"aria-label":N,children:a(`table`,{class:`cw-table`,children:[a(`thead`,{children:a(`tr`,{children:[e.columns.map(e=>{let t=u?.column.name===e.name?u.dir:null;return a(`th`,{scope:`col`,"aria-sort":t===`asc`?`ascending`:t===`desc`?`descending`:`none`,children:a(`button`,{type:`button`,class:`cw-sort`,onClick:()=>S(e),children:[e.name,t===`asc`&&a(i,{}),t===`desc`&&a(l,{})]})},e.name)}),a(`th`,{scope:`col`,children:a(`span`,{class:`cw-sort`,children:M})})]})}),a(`tbody`,{children:x.map(t=>a(`tr`,{children:[e.columns.map(n=>a(ie,{row:t,column:n,columns:e.columns},n.name)),a(ae,{row:t})]},t.key))})]})}),!m&&b.length>25&&a(`div`,{class:`cw-actions`,children:a(o,{variant:`quiet`,size:`sm`,onClick:()=>h(!0),children:`Show all`})}),a(`p`,{class:`cw-note`,children:P}),a(`div`,{class:`cw-actions`,children:[a(o,{size:`sm`,icon:a(r,{}),onClick:()=>s(`csv`),children:k}),a(o,{size:`sm`,icon:a(n,{}),onClick:()=>{navigator.clipboard?.writeText(X({columns:e.columns,rows:b})).then(()=>_(!0),()=>_(!1)),s(`copy`)},children:g?j:A}),t&&a(o,{variant:`quiet`,size:`sm`,disabled:v,onClick:()=>{y(!0),c()},children:v?`Saved to memory`:`Save to memory`})]})]})}var se=[g,_].join(`
`);export{w as a,F as i,oe as n,v as o,H as r,se as t};