(() => {
'use strict';
const form = document.querySelector('#contact-form');
if (!form) return;
const n = window.Nortivo;
if (!n?.register || !window.crypto?.randomUUID) return;
n.register({
 en:{'ticketHelp.title':'Find an email support ticket','ticketHelp.text':'Use your NT ticket number and the email address from your enquiry. Invest conversations and development requests, and KORVNT enquiries, have their own return routes.','ticketHelp.action':'Find my email ticket','ticketHelp.other':'For another request, return to the service you contacted.','ticketHelp.invest':'Invest support and development requests','ticketHelp.korvnt':'KORVNT enquiries','ticketHelp.controllerLoading':'The form is loading. If sending stays unavailable, keep a copy of your message and','ticketHelp.reloadForm':'reload this form'},
 nb:{'ticketHelp.title':'Finn en supportsak fra e-post','ticketHelp.text':'Bruk NT-saksnummeret og e-postadressen fra henvendelsen. Invest-samtaler, utviklingsforespørsler og KORVNT-henvendelser har egne returveier.','ticketHelp.action':'Finn supportsaken min','ticketHelp.other':'For en annen henvendelse, gå tilbake til tjenesten du kontaktet.','ticketHelp.invest':'Invest-support og utviklingsforespørsler','ticketHelp.korvnt':'KORVNT-henvendelser','ticketHelp.controllerLoading':'Skjemaet lastes. Hvis du fortsatt ikke kan sende, ta en kopi av meldingen og','ticketHelp.reloadForm':'last skjemaet på nytt'}
});
const feedback = document.querySelector('#contact-feedback');
const submit = form.querySelector('[type=submit]');
let busy = false, success = null, failure = null;
let submission = null;
const fields = ['contact-name', 'contact-email', 'contact-message'];
const errors = new Map();
function draftSignature() {
 return JSON.stringify([form.elements.name.value.trim(),form.elements.email.value.trim().toLowerCase(),form.elements.type.value,form.elements.message.value.trim(),form.elements.company.value]);
}
function render() {
 for (const id of fields) {
  const input = document.getElementById(id);
  const key = errors.get(id);
  input.setAttribute('aria-invalid', String(Boolean(key)));
  document.getElementById(id + '-error').textContent = key ? n.translate(key) : '';
 }
 feedback.replaceChildren();
 feedback.className = 'form-feedback' + (success ? ' success' : failure ? ' error' : '');
 if (success) {
  feedback.append(document.createTextNode(n.translate(success.confirmationSent === false ? 'contact.deliveryWarning' : 'contact.success')));
  const number = document.createElement('strong'); number.textContent = success.number; feedback.append(number);
  const link = document.createElement('a'); link.href = '/' + n.getLanguage() + '/support/#find'; link.textContent = n.translate('contact.track');
  link.addEventListener('click', event => {
   if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
   // Carry the enquiry within this tab, never in a URL or a shared browser store.
   try { window.sessionStorage.setItem('nortivo-enquiry-handoff-v1', JSON.stringify({number:success.number,email:success.email,expiresAt:Date.now()+15*60*1000})); } catch {}
  });
  feedback.append(link);
 } else if (failure) feedback.textContent = n.translate(failure);
 const label = submit.querySelector('span');
 label.textContent = n.translate(busy ? 'contact.sending' : 'contact.submit');
 submit.disabled = busy || Boolean(success && success.signature === draftSignature());
 form.setAttribute('aria-busy', String(busy));
}
form.addEventListener('input', event => {
 if (success) { success = null; render(); }
 if (errors.has(event.target.id)) { errors.delete(event.target.id); render(); }
});
form.addEventListener('submit', async event => {
 event.preventDefault();
 if (busy || (success && success.signature === draftSignature())) return;
 success = null;
 errors.clear(); failure = null;
 const name = form.elements.name.value.trim();
 const email = form.elements.email.value.trim();
 const message = form.elements.message.value.trim();
 if (!name) errors.set('contact-name', 'contact.required');
 if (!email || !form.elements.email.validity.valid) errors.set('contact-email', 'contact.emailError');
 if (message.length < 10) errors.set('contact-message', 'contact.messageError');
 if (errors.size) {
  failure = 'contact.validation'; render(); document.getElementById(errors.keys().next().value).focus(); return;
 }
 busy = true; render();
 const controller = new AbortController(); const deadline = setTimeout(() => controller.abort(), 20000);
 try {
  const language = n.getLanguage();
  const subject = (language === 'nb' ? 'Prosjekthenvendelse: ' : 'Project enquiry: ') + n.translate('contact.' + form.elements.type.value);
  const signature = draftSignature();
  // A timeout is ambiguous: retry this exact command, including its original
  // language, until it succeeds or the visitor changes the enquiry.
  if (!submission || submission.signature !== signature) submission = {signature,payload:{submissionId:window.crypto.randomUUID(),name,email,subject,message,company:form.elements.company.value,language}};
  const response = await fetch('/.netlify/functions/tickets', {method:'POST', credentials:'same-origin', signal:controller.signal, headers:{'Content-Type':'application/json'}, body:JSON.stringify(submission.payload)});
  const result = await response.json();
  if (!response.ok || !result.ticket?.ticket_number) throw new Error('request-failed');
  success = {number: result.ticket.ticket_number, email, confirmationSent: result.confirmationSent, signature};
  submission = null;
 } catch { failure = 'contact.failed'; }
 finally { clearTimeout(deadline); busy = false; render(); feedback.focus(); }
});
document.addEventListener('nortivo:language', render);
render();
document.getElementById('contact-controller-note').hidden = true;
})();
