import{E as e,J as t,K as n,O as r,X as i,Y as a,a as o,c as s,d as c,l,t as u,u as d}from"./styles-CwCqYPTW.js";import{a as f,d as p,i as m,p as h}from"./hooks.module-CkH7IRAB.js";var ee=`I need your OK to use your browser for this.`,te=`Allow Coere browser use`,ne=`Cori works in a Coere tab group and you can stop it anytime.`,g=`Allow`,_=`Not now`,v=`Allowed. Starting now.`,y=e=>`Always allow on ${e}`,b=`Here's my plan`,re=`Start`,x=`Cancel`,ie=`Stop`,ae=`Got it, starting the task`,oe=`here`,se={openGmail:`Open Gmail`,openCalendar:`Open Google Calendar`,writeEmail:`Write the email in your style`,saveDraft:`Save it as a draft`,send:`Send it`,addEvent:`Add the event`,saveEvent:`Save it to your calendar`,rewrite:`Rewrite it in your style`,readPage:`Read the page`,workOnPage:`Work on the page step by step`,readForm:`Read the form`,readJob:`Read the job`,fillFromMemory:`Fill it in from your memory`,reviewFirst:`Show you every answer before anything is sent`},ce=e=>`Find your recent emails with ${e}`,le=e=>`Work on ${e}`,S={running:`Working`,waiting:`Waiting for you`,taken_over:`You have control`,done:`Done`,form_sent:`Form sent`,form_filled:`Filled, not sent`,stopped:`Stopped`,stuck:`I got stuck`};function C(e,t){return e===`sent`?t?`Sent to ${t}`:`Sent`:w[e]}var w={draft_saved:`Draft saved in Gmail`,event_added:`Event added to your calendar`,rewritten:`Rewritten`,kept:`Kept the original`,done:`Done`,form_sent:`Form sent`,form_filled:`Filled, not sent`,stopped:`Stopped`,stuck:`I got stuck`},T={open:`Open`,openDraft:`Open draft`,delete_draft:`Delete draft`,undo_send:`Undo send`,delete_event:`Delete event`,undo:`Undo`,clear:`Clear`,try_pro:`Try with Pro`},E=`It's sent now, so there's no undo.`,D=`Stopped. Coere Browser Use is off.`,O=`Keep going`,k=`I need to see this page. Press Coere's toolbar button to let me look.`,A=`This page asked me to do something you didn't ask for. I stopped.`,j={busy:`I'm already working on a task like this. Stop it first, or wait until it's done.`,blocked_site:`That site is on your blocked list, so I won't work there.`,not_ready:`I can't do that kind of task yet.`,no_plan:`I couldn't work out a plan for that. Try saying it another way.`},M=`Okay, I won't do that.`,N=`Stop`,P={to:`To`,cc:`Cc`,subject:`Subject`,body:`Message`,title:`Title`,when:`When`,where:`Where`,guests:`Guests`,address:`Address`},F={gmail:`Gmail`,calendar:`Google Calendar`,docs:`Google Docs`},I=`Check before you send`,L=`Check what Cori will fill in`,R=`Your details to copy`,z=`Filled`,B=`Left blank`,V=`Left for you`,H=`Submit`,U=`Go on`,W=`Fill in`,ue=e=>`Page ${e}`,de=t(`CursorIcon`,()=>a(`path`,{d:`M6 4.5l12 6.2-5.4 1.5-2.3 5.3z`}));t(`ArrowUpRightIcon`,()=>a(`path`,{d:`M8 16L16.5 7.5M9.5 7.5h7v7`}));var fe=t(`GlobeIcon`,()=>a(p,{children:[a(`circle`,{cx:`12`,cy:`12`,r:`7.75`}),a(`path`,{d:`M4.5 12h15M12 4.25c2.2 2.3 3.2 4.9 3.2 7.75S14.2 17.45 12 19.75C9.8 17.45 8.8 14.85 8.8 12S9.8 6.55 12 4.25z`})]})),pe=t(`PenIcon`,()=>a(`path`,{d:`M14.5 6l3.5 3.5M5 19l1-4.5L15.8 4.7a1.5 1.5 0 012.1 0l1.4 1.4a1.5 1.5 0 010 2.1L9.5 18z`})),me=t(`SendPlaneIcon`,()=>a(`path`,{d:`M19.5 4.5L10.5 13.5M19.5 4.5l-5.5 15-3.5-6-6-3.5z`})),he=t(`CalendarIcon`,()=>a(p,{children:[a(`rect`,{x:`4.5`,y:`5.5`,width:`15`,height:`14`,rx:`2.25`}),a(`path`,{d:`M4.5 10h15M8.5 3.5v4M15.5 3.5v4`})]})),ge=t(`SaveIcon`,()=>a(`path`,{d:`M4.5 13.5v4.25c0 .97.78 1.75 1.75 1.75h11.5c.97 0 1.75-.78 1.75-1.75V13.5M8.5 10l2.5 2.5 4.5-5`})),_e=t(`OpenIcon`,()=>a(p,{children:[a(`rect`,{x:`4.5`,y:`5`,width:`15`,height:`14`,rx:`2.25`}),a(`path`,{d:`M4.5 9h15`})]}));function ve(e){return e.isTrusted!==!1}var G=e=>t=>{ve(t)&&e()},ye={gmail:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="52 42 88 66">
<path fill="#4285f4" d="M58 108h14V74L52 59v43c0 3.32 2.69 6 6 6"/>
<path fill="#34a853" d="M120 108h14c3.32 0 6-2.69 6-6V59l-20 15"/>
<path fill="#fbbc04" d="M120 48v26l20-15v-8c0-7.42-8.47-11.65-14.4-7.2"/>
<path fill="#ea4335" d="M72 74V48l24 18 24-18v26L96 92"/>
<path fill="#c5221f" d="M52 51v8l20 15V48l-5.6-4.2c-5.94-4.45-14.4-.22-14.4 7.2"/>
</svg>`,calendar:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
<g transform="translate(3.75 3.75)">
<path fill="#fff" d="M148.882 43.618l-47.368-5.263-57.895 5.263-5.264 52.632 5.263 52.632 52.632 6.579 52.632-6.579 5.263-53.947z"/>
<path fill="#1a73e8" d="M65.211 125.276c-3.934-2.658-6.658-6.539-8.145-11.671l9.132-3.763c.829 3.158 2.276 5.605 4.342 7.342 2.053 1.737 4.553 2.592 7.474 2.592 2.987 0 5.553-.908 7.697-2.724s3.224-4.132 3.224-6.934c0-2.868-1.132-5.211-3.395-7.026s-5.105-2.724-8.5-2.724h-5.276v-9.039H76.5c2.921 0 5.382-.789 7.382-2.368 2-1.579 3-3.737 3-6.487 0-2.447-.895-4.395-2.684-5.855s-4.053-2.197-6.803-2.197c-2.684 0-4.816.711-6.395 2.145s-2.724 3.197-3.447 5.276l-9.039-3.763c1.197-3.395 3.395-6.395 6.618-8.987 3.224-2.592 7.342-3.895 12.342-3.895 3.697 0 7.026.711 9.974 2.145 2.947 1.434 5.263 3.421 6.934 5.947 1.671 2.539 2.5 5.382 2.5 8.539 0 3.224-.776 5.947-2.329 8.184-1.553 2.237-3.461 3.947-5.724 5.145v.539c2.987 1.25 5.421 3.158 7.342 5.724 1.908 2.566 2.868 5.632 2.868 9.211s-.908 6.776-2.724 9.579c-1.816 2.803-4.329 5.013-7.513 6.618-3.197 1.605-6.789 2.421-10.776 2.421C73.408 129.263 69.145 127.934 65.211 125.276z"/>
<path fill="#1a73e8" d="M121.25 79.961l-9.974 7.25-5.013-7.605 17.987-12.974h6.895v61.197h-9.895z"/>
<path fill="#ea4335" d="M148.882 196.25l47.368-47.368-23.684-10.526-23.684 10.526-10.526 23.684z"/>
<path fill="#34a853" d="M33.092 172.566l10.526 23.684h105.263v-47.368H43.618z"/>
<path fill="#4285f4" d="M12.039-3.75C3.316-3.75-3.75 3.316-3.75 12.039v136.842l23.684 10.526 23.684-10.526V43.618h105.263l10.526-23.684L148.882-3.75z"/>
<path fill="#188038" d="M-3.75 148.882v31.579c0 8.724 7.066 15.789 15.789 15.789h31.579v-47.368z"/>
<path fill="#fbbc04" d="M148.882 43.618v105.263h47.368V43.618l-23.684-10.526z"/>
<path fill="#1967d2" d="M196.25 43.618V12.039c0-8.724-7.066-15.789-15.789-15.789h-31.579v47.368z"/>
</g>
</svg>
`,docs:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 47 65">
<defs><linearGradient id="fold" x1="50%" y1="8.6%" x2="50%" y2="100%"><stop offset="0" stop-color="#1a237e" stop-opacity=".2"/><stop offset="1" stop-color="#1a237e" stop-opacity=".02"/></linearGradient></defs>
<path fill="#4285f4" d="M29.375 0H4.406C1.983 0 0 1.994 0 4.432v56.136C0 63.006 1.983 65 4.406 65h38.188C45.017 65 47 63.006 47 60.568V17.727L29.375 0z"/>
<path fill="url(#fold)" d="M30.664 16.431L47 32.858V17.727z"/>
<path fill="#f1f1f1" d="M11.75 47.273h23.5v-2.955h-23.5zm0 5.909h17.625v-2.955H11.75zm0-20.682v2.955h23.5V32.5zm0 8.864h23.5v-2.955h-23.5z"/>
<path fill="#a1c2fa" d="M29.375 0v13.295c0 2.449 1.972 4.432 4.406 4.432H47z"/>
</svg>
`},K=new Map;function be(e){if(!K.has(e)){let t=s(ye[e]);K.set(e,t&&t.children.length>0?t:null)}return K.get(e)??null}function q({icon:e,size:t=16}){let n=c(`coere-site`),r=e===`globe`?null:be(e);if(!r)return a(fe,{size:t,class:`coere-act-site-globe`});let{width:i,height:o,...s}=r.attrs;return h(`svg`,{...d(s,n),class:`coere-act-site`,"data-site":e,width:t,height:t,"aria-hidden":`true`,focusable:`false`},...l(r,n))}var J=e=>`f${e.id}`;function xe({model:e,onAnswer:t}){let n=e.form,r=c(`coere-act-form`),[i,s]=m({});f(()=>s({}),[e.step]);let l=e=>G(()=>t(e,i)),u=(e,t)=>s(n=>{let r={...n};return t===e.value?delete r[J(e)]:r[J(e)]=t,r}),d=new Set([...n.filled,...n.blank,...n.yours].map(e=>e.page)).size>1,p=(e,t)=>t.length===0?null:a(`section`,{class:`coere-act-form-part`,"aria-label":e,children:[a(`h3`,{class:`coere-act-form-head`,children:[e,` `,a(`span`,{class:`coere-act-form-count`,children:t.length})]}),t.map(e=>a(Se,{row:e,value:i[J(e)]??e.value,pages:d,copy:n.mode===`copy`,onEdit:t=>u(e,t)},e.id))]}),h=n.mode===`fill`?W:n.canSubmit?H:U;return a(`section`,{class:`coere-act-card coere-act-review coere-act-form`,"aria-labelledby":r,children:[a(`p`,{id:r,class:`coere-act-card-title`,children:[a(q,{icon:e.site.icon}),a(`span`,{children:n.mode===`review`?I:n.mode===`fill`?L:R})]}),a(`p`,{class:`coere-act-card-line`,children:e.line}),n.errors.length>0&&a(`div`,{class:`coere-act-form-errors`,role:`alert`,children:[a(`strong`,{children:`The form says`}),a(`ul`,{children:n.errors.map(e=>a(`li`,{children:e},e))})]}),a(`div`,{class:`coere-act-form-body`,children:[p(z,n.filled),p(B,n.blank),p(V,n.yours)]}),a(`div`,{class:`coere-act-actions`,children:[n.mode!==`copy`&&a(o,{variant:`primary`,size:`sm`,onClick:l(`allow`),children:h}),n.mode===`review`&&a(o,{size:`sm`,onClick:l(0),children:`Not now`}),n.mode===`fill`&&e.allowForTask&&a(o,{size:`sm`,onClick:l(`allow_task`),children:`Allow for this task`}),n.mode===`copy`&&a(o,{variant:`primary`,size:`sm`,onClick:l(0),children:`Done`}),a(o,{variant:`quiet`,size:`sm`,class:`coere-act-stop`,onClick:l(`stop`),children:N})]})]})}function Se({row:e,value:t,pages:n,copy:r,onEdit:i}){let o=c(`coere-act-form-field`),[s,l]=m(!1),u=t.length>60||t.includes(`
`),d=e=>i(e.currentTarget.value),f;f=e.editable?e.options.length>0&&!e.multiple?a(`select`,{id:o,class:`coere-act-input`,value:t,onChange:d,children:[a(`option`,{value:``,children:``}),e.options.map(e=>a(`option`,{value:e,children:e},e))]}):u?a(`textarea`,{id:o,class:`coere-act-input`,rows:4,value:t,onInput:d}):a(`input`,{id:o,class:`coere-act-input`,type:`text`,value:t,onInput:d}):a(`span`,{class:`coere-act-field-value`,children:t});let p=G(()=>{navigator.clipboard?.writeText(t).then(()=>l(!0))});return a(`div`,{class:`coere-act-form-row`,"data-long":u?``:void 0,children:[a(`label`,{class:`coere-act-field-label`,for:e.editable?o:void 0,children:[e.label,e.required&&a(`span`,{class:`coere-act-form-req`,children:[` `,`Required`]}),n&&a(`span`,{class:`coere-act-form-page`,children:[` `,ue(e.page)]})]}),a(`div`,{class:`coere-act-form-value`,children:[f,r&&t!==``&&a(`button`,{type:`button`,class:`coere-act-chip`,onClick:p,children:s?`Copied`:`Copy`})]}),e.note&&a(`p`,{class:`coere-act-form-note`,children:e.note})]})}function Ce({model:e,onAnswer:t}){return e.form?a(xe,{model:e,onAnswer:t}):a(we,{model:e,onAnswer:t})}function we({model:e,onAnswer:t}){let n=c(`coere-act-review`),[r,i]=m({});f(()=>i({}),[e.step]);let s=e=>G(()=>t(e,r));return a(`section`,{class:`coere-act-card coere-act-review`,"aria-labelledby":n,children:[a(`p`,{id:n,class:`coere-act-card-title`,children:[a(q,{icon:e.site.icon}),a(`span`,{children:e.line})]}),e.reason&&a(`p`,{class:`coere-act-card-line`,children:e.reason}),e.fields.length>0&&a(`div`,{class:`coere-act-fields`,children:e.fields.map(e=>a(Ee,{field:e,value:r[e.label]??e.value,onEdit:t=>i(n=>Te(n,e,t))},e.label))}),e.choices.length>0?a(`div`,{class:`coere-act-chips`,role:`group`,"aria-labelledby":n,children:e.choices.map((e,t)=>a(`button`,{type:`button`,class:`coere-act-chip`,onClick:s(t),children:e},e))}):null,a(`div`,{class:`coere-act-actions`,children:[e.choices.length===0&&a(o,{variant:`primary`,size:`sm`,onClick:s(`allow`),children:`Allow`}),e.choices.length===0&&e.allowForTask&&a(o,{size:`sm`,onClick:s(`allow_task`),children:`Allow for this task`}),a(o,{variant:`quiet`,size:`sm`,class:`coere-act-stop`,onClick:s(`stop`),children:N})]})]})}function Te(e,t,n){let r={...e};return n===t.value?delete r[t.label]:r[t.label]=n,r}function Ee({field:e,value:t,onEdit:n}){let r=c(`coere-act-field`),i=e.label===P.body;if(!e.editable)return a(`div`,{class:`coere-act-field`,"data-long":i?``:void 0,children:[a(`span`,{class:`coere-act-field-label`,children:e.label}),a(`span`,{class:`coere-act-field-value`,children:e.value})]});let o=e=>n(e.currentTarget.value);return a(`div`,{class:`coere-act-field is-editable`,"data-long":i?``:void 0,children:[a(`label`,{class:`coere-act-field-label`,for:r,children:e.label}),i?a(`textarea`,{id:r,class:`coere-act-input`,rows:5,value:t,onInput:o}):a(`input`,{id:r,class:`coere-act-input`,type:`text`,value:t,onInput:o})]})}var De={open:_e,search:n,write:pe,save:ge,send:me,calendar:he,click:de,read:r};function Oe({model:e,onStart:t,onCancel:n,onStop:r,onChoose:i}){let s=c(`coere-act-plan`),l=c(`coere-act-plan-ask`);return a(`section`,{class:`coere-act-card coere-act-plan`,"aria-labelledby":s,children:[a(`h3`,{id:s,class:`coere-act-card-title`,children:b}),a(`ol`,{class:`coere-act-plan-lines`,children:e.lines.slice(0,5).map((e,t)=>{let n=De[e.icon];return a(`li`,{class:`coere-act-plan-line`,children:[a(`span`,{class:`coere-act-plan-n`,"aria-hidden":`true`,children:t+1}),a(n,{size:15}),a(`span`,{children:e.text})]},t)})}),e.resolve&&a(`div`,{class:`coere-act-plan-ask`,children:[a(`p`,{id:l,class:`coere-act-card-line`,children:e.resolve.question}),a(`div`,{class:`coere-act-chips`,role:`group`,"aria-labelledby":l,children:[...e.resolve.choices,`Something else`].map((e,t)=>a(`button`,{type:`button`,class:`coere-act-chip`,onClick:()=>i(t),children:e},t))})]}),a(`div`,{class:`coere-act-actions`,children:e.resolve?a(o,{variant:`quiet`,size:`sm`,onClick:n,children:x}):e.startsAtOnce?a(o,{variant:`quiet`,size:`sm`,class:`coere-act-stop`,onClick:r,children:ie}):a(p,{children:[a(o,{variant:`primary`,size:`sm`,onClick:t,children:re}),a(o,{variant:`quiet`,size:`sm`,onClick:n,children:x})]})})]})}var ke=new Set([`delete_draft`,`undo_send`,`delete_event`,`undo`,`clear`]);function Ae(e,t){let n=e.undoUntil!==null&&t>=e.undoUntil,r=e.chips.filter(e=>!(n&&ke.has(e))),i=[...e.lines];return e.reason===`injection`&&i.unshift(A),n&&e.chips.includes(`undo_send`)&&i.push(E),{title:e.outcome===`stopped`&&e.reason===`off`?D:C(e.outcome,e.name),lines:i.slice(0,3),chips:r.map(t=>({chip:t,words:je(t,e)}))}}function je(e,t){return e===`open`?t.outcome===`draft_saved`?T.openDraft:T.open:T[e]}function Y(e,t){return e.undoUntil!==null&&t<e.undoUntil?e.undoUntil:null}var X=new Set([`draft_saved`,`sent`,`event_added`,`rewritten`,`done`]);function Me({result:e,site:t,onChip:n}){let r=c(`coere-act-result`),i=Z(e);return a(`section`,{class:`coere-act-card coere-act-result`,"aria-labelledby":r,"data-outcome":e.outcome,children:a(Q,{titleId:r,view:i,site:t,finished:X.has(e.outcome),onChip:n})})}function Z(e){let[t,n]=m(()=>Date.now());return f(()=>{let r=Y(e,t);if(r===null)return;let i=setTimeout(()=>n(Date.now()),Math.max(0,r-Date.now()));return()=>clearTimeout(i)},[e,t]),Ae(e,t)}function Q(t){return a(p,{children:[a(`h3`,{id:t.titleId,class:`coere-act-card-title`,children:[t.site&&a(q,{icon:t.site.icon}),a(`span`,{children:t.view.title}),t.finished&&a(e,{size:15,class:`coere-act-done`})]}),t.view.lines.length>0&&a(`ul`,{class:`coere-act-result-lines`,children:t.view.lines.map((e,t)=>a(`li`,{children:e},t))}),t.view.chips.length>0&&a(`div`,{class:`coere-act-chips`,children:t.view.chips.map(({chip:e,words:n})=>a(`button`,{type:`button`,class:`coere-act-chip`,"data-chip":e,onClick:()=>t.onChip(e),children:n},e))})]})}function Ne({model:e,onFocus:t,onTakeOver:n,onStop:r,onChip:i}){let s=c(`coere-act-task`),l=e.result===null&&(e.status===`running`||e.status===`waiting`||e.status===`taken_over`);return a(`section`,{class:`coere-act-card coere-act-task`,"aria-labelledby":s,"data-status":e.status,children:[a(`div`,{class:`coere-act-task-head`,children:[a(`button`,{type:`button`,class:`coere-act-site-link`,onClick:t,children:[a(q,{icon:e.site.icon}),a(`span`,{children:e.site.name})]}),a(`span`,{class:`coere-act-status`,"data-status":e.status,children:S[e.status]})]}),e.result?a(Pe,{titleId:s,model:e,onChip:i}):a(p,{children:[a(`p`,{id:s,class:`coere-act-task-step`,role:`status`,children:e.step||`Working on task`}),l&&e.preview&&a(`button`,{type:`button`,class:`coere-act-preview`,onClick:t,"aria-label":e.site.name,children:a(`img`,{src:e.preview,alt:``,width:320,height:200})}),l&&a(`div`,{class:`coere-act-actions`,children:[e.status!==`taken_over`&&a(o,{size:`sm`,onClick:n,children:`Take over`}),a(o,{variant:`quiet`,size:`sm`,class:`coere-act-stop`,onClick:r,children:`Stop`})]})]})]})}function Pe({titleId:e,model:t,onChip:n}){let r=t.result,i=Z(r??Fe);return r?a(Q,{titleId:e,view:i,site:null,finished:X.has(r.outcome),onChip:n}):null}var Fe={outcome:`done`,name:null,lines:[],chips:[],undoUntil:null,reason:null},$=[`
.coere-act-overlay {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

.coere-act-overlay[data-hidden] {
  visibility: hidden;
}

.coere-act-glow {
  --coere-act-glow-size: 14px;
  position: absolute;
  inset: 0;
  opacity: 0.7;
  pointer-events: none;
  animation: coere-act-breathe 2.4s ease-in-out infinite alternate;
}

.coere-act-glow-edge,
.coere-act-glow-corner {
  position: absolute;
  transition:
    width var(--coere-dur-slow) var(--coere-ease),
    height var(--coere-dur-slow) var(--coere-ease),
    opacity var(--coere-dur-slow) var(--coere-ease);
}

.coere-act-glow-edge[data-edge='top'],
.coere-act-glow-edge[data-edge='bottom'] {
  left: var(--coere-act-glow-size);
  right: var(--coere-act-glow-size);
  height: var(--coere-act-glow-size);
}

.coere-act-glow-edge[data-edge='left'],
.coere-act-glow-edge[data-edge='right'] {
  top: var(--coere-act-glow-size);
  bottom: var(--coere-act-glow-size);
  width: var(--coere-act-glow-size);
}

.coere-act-glow-edge[data-edge='top'] {
  top: 0;
  background: linear-gradient(to bottom, var(--coere-brand), transparent);
}

.coere-act-glow-edge[data-edge='bottom'] {
  bottom: 0;
  background: linear-gradient(to top, var(--coere-brand), transparent);
}

.coere-act-glow-edge[data-edge='left'] {
  left: 0;
  background: linear-gradient(to right, var(--coere-brand), transparent);
}

.coere-act-glow-edge[data-edge='right'] {
  right: 0;
  background: linear-gradient(to left, var(--coere-brand), transparent);
}

.coere-act-glow-corner {
  width: var(--coere-act-glow-size);
  height: var(--coere-act-glow-size);
}

/* Each corner fades from clear at its inner point to the accent at 14 px, which meets both bands beside it. */
.coere-act-glow-corner[data-corner='tl'] {
  top: 0;
  left: 0;
  background: radial-gradient(circle at 100% 100%, transparent 0, var(--coere-brand) var(--coere-act-glow-size));
}

.coere-act-glow-corner[data-corner='tr'] {
  top: 0;
  right: 0;
  background: radial-gradient(circle at 0 100%, transparent 0, var(--coere-brand) var(--coere-act-glow-size));
}

.coere-act-glow-corner[data-corner='br'] {
  bottom: 0;
  right: 0;
  background: radial-gradient(circle at 0 0, transparent 0, var(--coere-brand) var(--coere-act-glow-size));
}

.coere-act-glow-corner[data-corner='bl'] {
  bottom: 0;
  left: 0;
  background: radial-gradient(circle at 100% 0, transparent 0, var(--coere-brand) var(--coere-act-glow-size));
}

/* Under Take over the glow stops and thins to a still 2 px line, so the person sees Cori is waiting. */
.coere-act-glow[data-mode='still'] {
  --coere-act-glow-size: 2px;
  animation: none;
  opacity: 0.85;
}

.coere-act-glow[data-mode='still'] .coere-act-glow-edge {
  background: var(--coere-brand);
}

.coere-act-glow[data-mode='still'] .coere-act-glow-corner {
  background: var(--coere-brand);
}

@keyframes coere-act-breathe {
  from {
    opacity: 0.55;
  }
  to {
    opacity: 0.85;
  }
}

/* Reduced motion: the glow holds still at 0.7. */
@media (prefers-reduced-motion: reduce) {
  .coere-act-glow,
  .coere-act-glow[data-mode] {
    animation: none !important;
  }

  .coere-act-glow[data-mode='working'] {
    opacity: 0.7;
  }
}
`,`
.coere-act-dock {
  position: absolute;
  left: 50%;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: min(560px, calc(100% - 32px));
  transform: translateX(calc(-50% + var(--coere-act-x, 0px)));
  touch-action: none;
}

.coere-act-dock-card {
  width: min(360px, 100%);
  pointer-events: auto;
}

.coere-act-float {
  position: absolute;
  pointer-events: auto;
}

.coere-act-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 8px 10px 10px 12px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-lg);
  background: var(--coere-surface);
  box-shadow: var(--coere-shadow-lg);
  color: var(--coere-fg);
  pointer-events: auto;
  cursor: grab;
}

.coere-act-bar:active {
  cursor: grabbing;
}

.coere-act-bar-head {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-2xs);
  font-weight: 500;
  line-height: 1.2;
  letter-spacing: 0.01em;
  user-select: none;
}

.coere-act-bar-head .coere-icon {
  flex: none;
  color: var(--coere-accent-text);
}

.coere-act-bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.coere-act-bar-cori {
  flex: none;
}

.coere-act-bar-step {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: var(--coere-text-sm);
  font-weight: 500;
  white-space: nowrap;
  text-overflow: ellipsis;
  user-select: none;
}

.coere-act-bar-buttons {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.coere-act-bar-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-pill);
  background: var(--coere-surface);
  color: var(--coere-fg);
  font-size: var(--coere-text-xs);
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--coere-dur-fast) var(--coere-ease),
    border-color var(--coere-dur-fast) var(--coere-ease),
    transform var(--coere-dur-fast) var(--coere-ease);
}

.coere-act-bar-btn:hover {
  background: var(--coere-tint);
  border-color: var(--coere-tint-line);
}

.coere-act-bar-btn:active {
  transform: scale(var(--coere-press-scale));
}

.coere-act-bar-btn:focus-visible {
  outline: 2px solid var(--coere-focus);
  outline-offset: 2px;
}

/* Go to chat is a ghost: no box until the pointer is on it. */
.coere-act-bar-btn[data-button='go_to_chat'] {
  border-color: transparent;
  background: transparent;
  color: var(--coere-fg-muted);
}

.coere-act-bar-btn[data-button='go_to_chat']:hover {
  background: var(--coere-fill-quiet-hover);
  color: var(--coere-fg);
}

/* Stop and Hand back are filled in ink: the one strong button, with no red in the palette. */
.coere-act-bar-btn[data-button='stop'] {
  border-color: var(--coere-fg);
  background: var(--coere-fg);
  color: var(--coere-bg);
}

.coere-act-bar-btn[data-button='stop']:hover {
  border-color: var(--coere-fg);
  background: color-mix(in srgb, var(--coere-fg) 86%, var(--coere-bg));
}

.coere-act-bar-btn[data-button='hand_back'] {
  border-color: var(--coere-accent);
  background: var(--coere-accent);
  color: var(--coere-on-accent);
}

.coere-act-bar-btn[data-button='hand_back']:hover {
  border-color: var(--coere-accent-hover);
  background: var(--coere-accent-hover);
}

/* Under 480 px the step takes its own line above the buttons. */
@media (max-width: 480px) {
  .coere-act-bar-row {
    flex-wrap: wrap;
    row-gap: 8px;
  }

  .coere-act-bar-step {
    flex-basis: calc(100% - 38px);
  }

  .coere-act-bar-buttons {
    flex-basis: 100%;
    justify-content: flex-end;
  }
}

@media (forced-colors: active) {
  .coere-act-bar,
  .coere-act-bar-btn {
    border: 1px solid CanvasText;
  }
}
`,`
.coere-act-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 13px 16px 14px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-lg);
  background: var(--coere-surface);
  color: var(--coere-fg);
  font-size: 13.5px;
  line-height: 1.5;
}

.coere-act-dock-card .coere-act-card {
  box-shadow: var(--coere-shadow-lg);
}

.coere-act-card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  line-height: 1.35;
  letter-spacing: -0.01em;
}

.coere-act-card-title > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.coere-act-site,
.coere-act-site-globe {
  flex: none;
}

.coere-act-site-globe {
  color: var(--coere-fg-muted);
}

.coere-act-done {
  flex: none;
  color: var(--coere-accent-text);
}

.coere-act-card-line {
  margin: 0;
  color: var(--coere-fg-muted);
}

.coere-act-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

/* A quiet button alone at the start lines its words up with the card's text, not its empty box. */
.coere-act-actions > .coere-btn--quiet:first-child {
  margin-left: -12px;
}

/* A stop in a card is a quiet button with ink words, the bar's Stop in a softer voice. */
.coere-act-stop.coere-btn--quiet {
  color: var(--coere-fg);
}

.coere-act-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.coere-act-chip {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--coere-tint-line);
  border-radius: var(--coere-radius-pill);
  background: var(--coere-tint);
  color: var(--coere-accent-text);
  font-size: var(--coere-text-xs);
  font-weight: 550;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--coere-dur-fast) var(--coere-ease),
    border-color var(--coere-dur-fast) var(--coere-ease),
    transform var(--coere-dur-fast) var(--coere-ease);
}

.coere-act-chip:hover {
  background: var(--coere-tint-strong);
  border-color: var(--coere-tint-line-strong);
}

.coere-act-chip:active {
  transform: scale(var(--coere-press-scale));
}

.coere-act-chip:focus-visible,
.coere-act-site-link:focus-visible,
.coere-act-preview:focus-visible,
.coere-act-input:focus-visible {
  outline: 2px solid var(--coere-focus);
  outline-offset: 2px;
}

/* A review card's fields: a label column and the value, which wraps and keeps its line breaks. */
.coere-act-fields {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--coere-radius-md);
  background: var(--coere-fill-quiet);
}

.coere-act-field {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
}

.coere-act-field-label {
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-xs);
}

.coere-act-field-value {
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.coere-act-field[data-long] .coere-act-field-value {
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
}

.coere-act-field.is-editable[data-long] {
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}

.coere-act-input {
  width: 100%;
  min-width: 0;
  padding: 5px 8px;
  border: 1px solid var(--coere-line-strong);
  border-radius: var(--coere-radius-sm);
  background: var(--coere-surface);
  color: var(--coere-fg);
  font-size: 13px;
  line-height: 1.45;
  resize: vertical;
}

.coere-act-input:hover {
  border-color: var(--coere-tint-line-strong);
}

/* The plan: numbered lines, each with its bare icon. */
.coere-act-plan-lines {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.coere-act-plan-line {
  display: grid;
  grid-template-columns: 16px 16px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.coere-act-plan-n {
  color: var(--coere-fg-subtle);
  font-size: var(--coere-text-xs);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.coere-act-plan-line .coere-icon {
  color: var(--coere-accent-text);
}

.coere-act-plan-ask {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.coere-act-result-lines {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  color: var(--coere-fg-muted);
  list-style: none;
}

.coere-act-result-lines li {
  overflow-wrap: anywhere;
}
`,`
.coere-act-task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.coere-act-site-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 2px 6px 2px 2px;
  border: 0;
  border-radius: var(--coere-radius-sm);
  background: transparent;
  color: var(--coere-fg);
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}

.coere-act-site-link span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-decoration: underline;
  text-decoration-color: transparent;
  text-underline-offset: 3px;
  transition: text-decoration-color var(--coere-dur-fast) var(--coere-ease);
}

.coere-act-site-link:hover span {
  text-decoration-color: currentColor;
}

.coere-act-status {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: var(--coere-radius-pill);
  background: var(--coere-fill-quiet);
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-2xs);
  font-weight: 600;
}

.coere-act-status::before {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  content: '';
}

.coere-act-status[data-status='running'],
.coere-act-status[data-status='waiting'],
.coere-act-status[data-status='taken_over'] {
  background: var(--coere-tint);
  color: var(--coere-accent-text);
}

.coere-act-status[data-status='running']::before {
  animation: coere-act-dot 1.2s ease-in-out infinite alternate;
}

.coere-act-status[data-status='done'] {
  background: var(--coere-tint);
  color: var(--coere-accent-text);
}

@keyframes coere-act-dot {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 1;
  }
}

.coere-act-task-step {
  margin: 0;
  overflow: hidden;
  color: var(--coere-fg-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
}

.coere-act-preview {
  display: block;
  width: min(320px, 100%);
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--coere-line);
  border-radius: var(--coere-radius-md);
  background: var(--coere-fill-quiet);
  cursor: pointer;
  /* The working tab's glow round its picture, as on the tab itself. */
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--coere-brand) 35%, transparent);
}

.coere-act-preview img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 10;
  object-fit: cover;
}

/* Rewrite: Cori and the line, then the old text struck through above the new. */
.coere-act-rewrite-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.coere-act-rewrite-head .coere-act-card-title {
  flex: 1;
  min-width: 0;
}

.coere-act-rewrite-text {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 240px;
  overflow-y: auto;
}

.coere-act-rewrite-was {
  color: var(--coere-fg-subtle);
  text-decoration-color: var(--coere-fg-subtle);
  white-space: pre-line;
}

.coere-act-rewrite-now {
  margin: 0;
  white-space: pre-line;
}

@media (prefers-reduced-motion: reduce) {
  .coere-act-status[data-status='running']::before {
    animation: none;
  }
}
`].join(`
`);[i,u,$].join(`
`);export{oe as C,C as D,ce as E,le as O,ae as S,y as T,k as _,Ce as a,b,F as c,ne as d,te as f,ee as g,O as h,Oe as i,g as l,M as m,Ne as n,q as o,x as p,Me as r,P as s,$ as t,v as u,_ as v,S as w,j as x,se as y};