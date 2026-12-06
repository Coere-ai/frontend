import{t as e}from"./actions-r7czYAyJ.js";var t=`.cx-bu{container-type:inline-size}.cx-bu-seg{border-radius:var(--coere-radius-pill);background:var(--coere-fill-quiet);flex:none;gap:2px;max-width:100%;padding:3px;display:inline-flex}.cx-bu-seg-opt{cursor:pointer;display:inline-flex;position:relative}.cx-bu-seg-opt input{opacity:0;cursor:pointer;margin:0;position:absolute;inset:0}.cx-bu-seg-face{border-radius:var(--coere-radius-pill);color:var(--coere-fg-muted);font-size:var(--coere-text-xs);white-space:nowrap;transition:color var(--coere-dur-fast) var(--coere-ease), background var(--coere-dur-fast) var(--coere-ease);align-items:center;gap:6px;padding:5px 12px;font-weight:500;display:inline-flex}.cx-bu-seg-opt:hover .cx-bu-seg-face{color:var(--coere-fg)}.cx-bu-seg-opt input:checked+.cx-bu-seg-face{background:var(--coere-surface);color:var(--coere-fg);box-shadow:var(--coere-shadow-sm)}.cx-bu-seg-opt input:focus-visible+.cx-bu-seg-face{outline:2px solid var(--coere-focus);outline-offset:1px}.cx-bu-seg-badge{border:1px solid var(--coere-tint-line);border-radius:var(--coere-radius-pill);background:var(--coere-tint);color:var(--coere-accent-text);padding:0 6px;font-size:10px;font-weight:600;line-height:1.5}@container (width<=520px){.cx-bu-seg{border-radius:var(--coere-radius-md);width:100%}.cx-bu-seg-opt{flex:1 1 0;min-width:0}.cx-bu-seg-face{border-radius:var(--coere-radius-sm);text-align:center;flex-direction:column;justify-content:center;gap:3px;width:100%;padding:6px 4px}}.cx-bu-list{flex-direction:column;gap:10px;display:flex}.cx-bu-list-h{margin:0}.cx-bu-list>.cx-set-start{flex:none}.cx-bu-sites{border:1px solid var(--coere-line);border-radius:var(--coere-radius-md);flex-direction:column;margin:0;padding:0;list-style:none;display:flex}.cx-bu-site{align-items:center;gap:10px;min-height:40px;padding:6px 8px 6px 12px;display:flex}.cx-bu-site+.cx-bu-site{border-top:1px solid var(--coere-line)}.cx-bu-host{min-width:0;color:var(--coere-fg);font-size:var(--coere-text-sm);white-space:nowrap;text-overflow:ellipsis;flex:1;overflow:hidden}.cx-bu-remove,.cx-bu-disclose{font:inherit;cursor:pointer;background:0 0;border:0}.cx-bu-remove{border-radius:var(--coere-radius-pill);color:var(--coere-fg-muted);font-size:var(--coere-text-xs);padding:4px 8px;font-weight:500}.cx-bu-remove:hover{background:var(--coere-fill-quiet-hover);color:var(--coere-fg)}.cx-bu-add{gap:8px;display:flex}.cx-bu-add-input{border:1px solid var(--coere-line-strong);border-radius:var(--coere-radius-md);background:var(--coere-surface);min-width:0;height:34px;color:var(--coere-fg);font:inherit;font-size:var(--coere-text-sm);flex:1;padding:0 12px}.cx-bu-add-input:focus-visible{border-color:var(--coere-accent);box-shadow:0 0 0 3px var(--coere-tint-strong);outline:none}.cx-bu-add-input[aria-invalid=true]{border-color:var(--coere-fg)}.cx-bu-keys{gap:4px;display:inline-flex}.cx-bu-disclose{color:var(--coere-fg);align-items:center;gap:4px;padding:0;display:inline-flex}.cx-bu-disclose .coere-icon{color:var(--coere-fg-muted);transition:transform var(--coere-dur-base) var(--coere-ease)}.cx-bu-disclose[aria-expanded=true] .coere-icon{transform:rotate(180deg)}.cx-bu-activity{flex-direction:column;align-items:flex-start;gap:10px;margin-top:12px;display:flex}.cx-bu-runs,.cx-bu-steps{margin:0;padding:0;list-style:none}.cx-bu-runs{flex-direction:column;gap:14px;width:100%;max-height:360px;display:flex;overflow-y:auto}.cx-bu-run{min-width:0}.cx-bu-run-head{justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 4px;display:flex}.cx-bu-run-title{font-weight:600}.cx-bu-run-head time{color:var(--coere-fg-subtle);font-size:var(--coere-text-xs);flex:none}.cx-bu-steps{border-left:2px solid var(--coere-line);color:var(--coere-fg-muted);font-size:var(--coere-text-xs);font-variant-numeric:tabular-nums;flex-direction:column;gap:2px;padding-left:12px;display:flex}.cx-bu-clear{margin-left:-12px}@media (prefers-reduced-motion:reduce){.cx-bu-disclose .coere-icon{transition:none}}`,n=[e,`
/* In the page's dock the card takes up to 460 px, for a label and a value on each row. */
.coere-act-dock-card[data-wide] {
  width: min(460px, 100%);
}

.coere-act-form {
  width: min(460px, calc(100vw - 32px));
  max-width: 100%;
  box-sizing: border-box;
}

.coere-act-form-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: min(52vh, 460px);
  margin: 0 -16px;
  padding: 2px 16px 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.coere-act-form-part {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.coere-act-form-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-xs);
  font-weight: 650;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.coere-act-form-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: var(--coere-radius-pill);
  background: var(--coere-fill-quiet);
  color: var(--coere-fg-muted);
  font-size: var(--coere-text-2xs);
  font-variant-numeric: tabular-nums;
}

.coere-act-form-row {
  display: grid;
  grid-template-columns: minmax(96px, 38%) minmax(0, 1fr);
  align-items: baseline;
  gap: 2px 10px;
  padding: 8px 10px;
  border-radius: var(--coere-radius-md);
  background: var(--coere-fill-quiet);
}

.coere-act-form-row[data-long] {
  grid-template-columns: minmax(0, 1fr);
}

.coere-act-form-row .coere-act-field-label {
  overflow-wrap: anywhere;
}

.coere-act-form-value {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.coere-act-form-value > .coere-act-input,
.coere-act-form-value > .coere-act-field-value {
  flex: 1 1 auto;
  min-width: 0;
}

.coere-act-form-value select.coere-act-input {
  height: 30px;
}

.coere-act-form-note {
  grid-column: 1 / -1;
  margin: 2px 0 0;
  color: var(--coere-fg-subtle);
  font-size: var(--coere-text-2xs);
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.coere-act-form-req,
.coere-act-form-page {
  color: var(--coere-fg-subtle);
  font-size: var(--coere-text-2xs);
}

.coere-act-form-errors {
  padding: 8px 12px;
  border-left: 3px solid var(--coere-accent-text);
  border-radius: var(--coere-radius-sm);
  background: var(--coere-tint);
  font-size: var(--coere-text-xs);
}

.coere-act-form-errors ul {
  margin: 4px 0 0;
  padding-left: 18px;
}
`,`.cr-act-here{color:var(--coere-accent-text);font:inherit;cursor:pointer;background:0 0;border:0;align-items:baseline;gap:6px;padding:0;display:inline-flex}.cr-act-here-word{text-underline-offset:3px;text-decoration:underline;text-decoration-thickness:1px}.cr-act-here-site{border:1px solid var(--coere-tint-line);border-radius:var(--coere-radius-pill);background:var(--coere-tint);font-size:var(--coere-text-xs);align-self:center;align-items:center;gap:5px;padding:1px 8px 1px 6px;font-weight:550;display:inline-flex}.cr-act-here:hover .cr-act-here-site{background:var(--coere-tint-strong)}.cr-act-here:focus-visible{outline:2px solid var(--coere-focus);outline-offset:2px;border-radius:var(--coere-radius-sm)}.cr-act-refused{font-size:var(--coere-text-sm);align-items:flex-start;gap:8px;margin:0;display:flex}.cr-act-refused .coere-icon{color:var(--coere-accent-text);flex:none;margin-top:2px}.cr-act-plan[data-answered] .coere-act-actions{display:none}`].join(`
`);export{t as n,n as t};