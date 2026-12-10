(() => {
  const body = document.body;
  const menuBtn = document.querySelector('[data-menu-toggle]');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => {
      const open = body.classList.toggle('menu-open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
  }
  document.querySelectorAll('[data-menu-close]').forEach((el) => {
    el.addEventListener('click', () => {
      body.classList.remove('menu-open');
      if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
    });
  });

  document.querySelectorAll('[data-bar]').forEach((el) => {
    const value = Number(el.dataset.bar);
    el.style.width = `${Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))}%`;
  });
  document.querySelectorAll('[data-bar-y]').forEach((el) => {
    const value = Number(el.dataset.barY);
    el.style.height = `${Math.max(2, Math.min(100, Number.isFinite(value) ? value : 0))}%`;
  });

  const fileInput = document.querySelector('#files');
  const preview = document.querySelector('[data-file-preview]');
  if (fileInput && preview) {
    fileInput.addEventListener('change', () => {
      preview.innerHTML = '';
      [...fileInput.files].forEach((file) => {
        const li = document.createElement('li');
        li.textContent = `${file.name} · ${(file.size / 1024 / 1024).toFixed(2)} MB`;
        preview.appendChild(li);
      });
    });
  }

  const typeSelect = document.querySelector('#type');
  if (typeSelect) {
    const apply = () => {
      const option = typeSelect.options[typeSelect.selectedIndex];
      const party = option ? option.dataset.party : '';
      document.querySelectorAll('[data-party-field]').forEach((field) => {
        const show = field.dataset.partyField === party;
        field.hidden = !show;
        field.querySelectorAll('select, input').forEach((input) => { input.disabled = !show; });
      });
    };
    typeSelect.addEventListener('change', apply);
    apply();
  }
})();
