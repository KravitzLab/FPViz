/* Kravitz Lab shared feedback form. No recording or analytics data is sent. */
(() => {
  'use strict';
  const script = document.currentScript;
  const app = script.dataset.app;
  const endpoint = 'https://analytics.lex-kravitz.workers.dev/feedback';
  const open = document.getElementById('kl-feedback-open');
  if (!open || !['FPX','FPViz','FEDViz','VPViz'].includes(app)) return;
  const style = document.createElement('style');
  style.textContent = `
    #kl-feedback-open{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;white-space:nowrap;text-decoration:none}
    #kl-feedback-open:hover,#kl-feedback-open:focus-visible{text-decoration:underline;color:var(--accent,inherit)}
    #kl-feedback-dialog{position:fixed;inset:0;margin:auto;box-sizing:border-box;width:min(460px,calc(100vw - 28px));max-height:calc(100vh - 28px);overflow:auto;padding:22px;border-radius:12px;border:1px solid var(--border,var(--line,GrayText));background:var(--panel,Canvas);color:var(--text,CanvasText);font:14px/1.5 system-ui,sans-serif;box-shadow:0 18px 80px #0006}
    #kl-feedback-dialog::backdrop{background:#0009}
    #kl-feedback-dialog form{display:grid;gap:12px;margin:0}
    #kl-feedback-dialog h2{font-size:20px;margin:0;line-height:1.3}
    #kl-feedback-dialog .kl-fb-head,#kl-feedback-dialog .kl-fb-actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
    #kl-feedback-dialog .kl-fb-actions{justify-content:flex-end}
    #kl-feedback-dialog label{display:grid;gap:5px;font-size:13px;font-weight:600;margin:0;color:inherit}
    #kl-feedback-dialog input,#kl-feedback-dialog textarea{box-sizing:border-box;width:100%;min-width:0;padding:9px 10px;font:inherit;color:inherit;background:var(--panel2,Canvas);border:1px solid var(--border,var(--line,GrayText));border-radius:6px}
    #kl-feedback-dialog textarea{resize:vertical;min-height:100px}
    #kl-feedback-dialog button{font:inherit;cursor:pointer;padding:7px 12px;border:1px solid var(--border,var(--line,GrayText));border-radius:6px;background:var(--panel2,Canvas);color:inherit}
    #kl-feedback-dialog button:disabled{opacity:.5;cursor:not-allowed}
    #kl-feedback-dialog .kl-fb-submit{background:var(--accent,#287b65);color:#fff;border-color:transparent;font-weight:650}
    #kl-feedback-dialog p{margin:0;font-size:12px;color:var(--muted,GrayText)}
    #kl-feedback-dialog [hidden]{display:none!important}
    #kl-feedback-dialog a{color:var(--accent,LinkText);text-decoration:underline}
    #kl-feedback-dialog .kl-fb-status{overflow-wrap:anywhere}
    #kl-feedback-widget{max-width:100%;overflow:auto}
  `;
  document.head.append(style);
  const dialog = document.createElement('dialog');
  dialog.id = 'kl-feedback-dialog';
  dialog.setAttribute('aria-labelledby','kl-feedback-heading');
  dialog.innerHTML = `<form>
    <div class="kl-fb-head"><h2 id="kl-feedback-heading">Share feedback</h2><button type="button" data-close aria-label="Close feedback">×</button></div>
    <p>Report a bug or suggest an improvement. No GitHub account needed.</p>
    <label>Title<input name="title" maxlength="120" required placeholder="Brief summary" autofocus></label>
    <label>Feedback<textarea name="message" maxlength="3000" rows="5" required placeholder="Describe your issue or suggestion…"></textarea></label>
    <p>Your feedback will be posted publicly on GitHub with the app version. Please do not include personal information or experimental data.</p>
    <div id="kl-feedback-widget"></div>
    <p class="kl-fb-status" role="status" aria-live="polite"></p>
    <button type="button" data-retry hidden>Retry verification</button>
    <div class="kl-fb-actions"><button type="button" data-close>Cancel</button><button type="submit" class="kl-fb-submit" disabled>Submit feedback</button></div>
    <p>Prefer to post non-anonymously? <a href="https://github.com/KravitzLab/${app}/issues/new" target="_blank" rel="noopener noreferrer">Click here to submit a GitHub issue</a>.</p>
  </form>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const title = form.elements.title, message = form.elements.message;
  const submit = form.querySelector('[type=submit]'), retry = form.querySelector('[data-retry]');
  const status = form.querySelector('[role=status]'), container = dialog.querySelector('#kl-feedback-widget');
  let widget = null, token = '', pending = false, epoch = 0, loading = null, sent = false;
  const version = () => (document.querySelector(script.dataset.versionSelector)?.textContent || '').trim().replace(/^v/i,'');
  const say = (value) => { status.textContent = value; };
  const refresh = () => { submit.disabled = pending || !token || sent || !title.value.trim() || !message.value.trim(); };
  const request = async (options = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(endpoint, {credentials:'omit', cache:'no-store', ...options, signal:controller.signal});
      const data = await response.json();
      return {response,data};
    } finally { clearTimeout(timer); }
  };
  function turnstileReady() {
    if (window.turnstile?.render) return Promise.resolve(window.turnstile);
    if (!loading) loading = new Promise((resolve,reject) => {
      const tag = document.createElement('script');
      const timer = setTimeout(() => {tag.remove();reject(new Error('Verification timed out.'));}, 20000);
      tag.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      tag.async = true;
      tag.onload = () => {clearTimeout(timer); if(window.turnstile?.render) resolve(window.turnstile); else reject(new Error('Verification unavailable.'));};
      tag.onerror = () => {clearTimeout(timer);tag.remove();reject(new Error('Could not load verification.'));};
      document.head.append(tag);
    }).catch(error => {loading=null;throw error;});
    return loading;
  }
  function clearWidget() {
    token = '';
    if(widget !== null) { try {window.turnstile.remove(widget);} catch {} }
    widget = null;
    container.replaceChildren();
    refresh();
  }
  async function verify() {
    const current = ++epoch;
    clearWidget();
    retry.hidden = true;
    say('Connecting to feedback service…');
    try {
      if(!/^\d+\.\d+\.\d+$/.test(version())) throw new Error('App version unavailable. Please refresh.');
      const {response,data} = await request();
      if(!response.ok || data.ready !== true || typeof data.siteKey !== 'string' || !data.siteKey) throw new Error('Feedback service is unavailable. Please try again later.');
      const turnstile = await turnstileReady();
      if(current !== epoch || !dialog.open) return;
      say('Verifying…');
      widget = turnstile.render(container,{
        sitekey:data.siteKey,action:'feedback',theme:'auto',appearance:'interaction-only',
        callback(value){if(current!==epoch || !dialog.open)return;token=value;if(!pending && !sent)say('');retry.hidden=true;refresh();},
        'expired-callback'(){if(current!==epoch)return;token='';if(!pending && !sent){say('Verification expired. Please verify again.');retry.hidden=false;}refresh();},
        'error-callback'(){if(current!==epoch)return;token='';if(!pending && !sent){say('Verification failed. Please retry.');retry.hidden=false;}refresh();}
      });
    } catch(error) {
      if(current!==epoch || !dialog.open)return;
      say(error.message || 'Feedback service unavailable.');retry.hidden=false;
    }
  }
  function show() {
    if(dialog.open)return;
    sent=false;dialog.showModal();verify();
  }
  open.addEventListener('click',show);
  document.querySelectorAll('[data-kl-feedback-link]').forEach(button=>button.addEventListener('click',()=>{const menu=button.closest('details');if(menu)menu.open=false;show();}));
  for(const button of form.querySelectorAll('[data-close]'))button.addEventListener('click',()=>{if(!pending)dialog.close();});
  dialog.addEventListener('cancel',event=>{if(pending)event.preventDefault();});
  // Keep host-app backdrop handlers from closing an in-flight submission.
  for(const type of ['pointerdown','click'])dialog.addEventListener(type,event=>{if(event.target===dialog)event.stopPropagation();});
  dialog.addEventListener('close',()=>{++epoch;clearWidget();});
  retry.addEventListener('click',()=>{if(!pending)verify();});
  form.addEventListener('input',refresh);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(pending || !token || sent || !title.value.trim() || !message.value.trim()) return;
    pending=true;refresh();retry.hidden=true;
    title.disabled=message.disabled=true;
    form.querySelectorAll('[data-close]').forEach(button=>button.disabled=true);
    say('Submitting feedback…');
    try {
      const payload={app,version:version(),title:title.value.trim(),message:message.value.trim(),token};
      const {response,data} = await request({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      if(!response.ok || data.success!==true) throw new Error(typeof data.error==='string'?data.error:'Feedback could not be submitted.');
      if(!Number.isInteger(data.issue) || data.issue<1) throw new Error('Submission returned an unexpected response. Check GitHub before retrying.');
      sent=true;title.value=message.value='';clearWidget();
      say('Thanks! Feedback submitted. ');
      const link=document.createElement('a');
      link.href='https://github.com/KravitzLab/'+app+'/issues/'+data.issue;
      link.target='_blank';link.rel='noopener noreferrer';link.textContent='View issue #'+data.issue+' ↗';status.append(link);
    } catch(error) {
      clearWidget();say(error.name==='AbortError'||error instanceof TypeError?'Could not confirm submission. Check GitHub before retrying.':error.message);
      retry.hidden=false;
    } finally {
      pending=false;title.disabled=message.disabled=false;
      form.querySelectorAll('[data-close]').forEach(button=>button.disabled=false);refresh();
    }
  });
})();
