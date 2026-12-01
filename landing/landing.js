const phone = document.getElementById('phone');
if (phone) {
  const form = phone.form;
  const button = form.querySelector('button[type="submit"]');
  const validate = () => {
    const value = phone.value.trim();
    const digits = value.replace(/\D/g, '');
    phone.setCustomValidity(value && (digits.length < 7 || digits.length > 15 || !/^[0-9+().\s-]+$/.test(value)) ? 'Please enter a valid phone number.' : '');
  };
  phone.addEventListener('input', validate);
  phone.addEventListener('change', validate);
  let sending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    validate();
    if (!form.reportValidity() || sending) return;
    const body = new URLSearchParams(new FormData(form));
    sending = true;
    button.disabled = true;
    try {
      const response = await fetch('/', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:body.toString()});
      if (!response.ok) throw new Error('Submission failed');
      if (!body.get('bot-field')) window.Dialed1nPixel?.confirmCallback();
      window.location.assign(form.action);
    } catch (_) {
      alert('We could not confirm your request. Please try again or book a time above.');
      sending = false;
      button.disabled = false;
    }
  });
}
