// Storage
const Data = {
  async saveUser(u){
    const users = JSON.parse(localStorage.getItem('users')||'{}');
    users[u.phone] = u; localStorage.setItem('users', JSON.stringify(users)); return u;
  },
  async getUser(phone){
    const users = JSON.parse(localStorage.getItem('users')||'{}'); return users[phone] || null;
  },
  async getBookingsByDate(dateStr){
    const all = JSON.parse(localStorage.getItem('barber_bookings')||'{}'); return (all[dateStr]||[]);
  },
  async createBooking(b){
    const all = JSON.parse(localStorage.getItem('barber_bookings')||'{}'); const arr = all[b.date]||[];
    const start = new Date(b.start), end = new Date(b.end);
    const overlap = arr.some(x=>{ const xs=new Date(x.start), xe=new Date(x.end); return (start < xe && end > xs); });
    if (overlap) throw new Error('SLOT_TAKEN'); arr.push(b); all[b.date]=arr; localStorage.setItem('barber_bookings', JSON.stringify(all)); return b;
  }
};

// Auth
const Auth = {
  async login(phone, pin){
    const u = await Data.getUser(phone.trim());
    if (!u) throw new Error('NOT_FOUND');
    if (String(u.pin)!==String(pin)) throw new Error('BAD_PIN');
    localStorage.setItem('currentUser', JSON.stringify(u)); return u;
  },
  logout(){ localStorage.removeItem('currentUser'); location.href='index.html'; },
  current(){ try{return JSON.parse(localStorage.getItem('currentUser')||'null');}catch{return null} }
};

document.addEventListener('DOMContentLoaded', ()=>{
  const cur = Auth.current();
  // Dynamic nav
  const navRegister = document.getElementById('navRegister');
  const navLogin = document.getElementById('navLogin');
  const navAdmin = document.getElementById('navAdmin');
  const navLogout = document.getElementById('navLogout');
  if (navRegister && navLogin && navAdmin && navLogout){
    const greetEl = document.createElement('span');
    greetEl.style.marginInlineEnd='12px'; greetEl.style.fontWeight='800';
    if (cur){
      greetEl.textContent = `היי, ${cur.firstName}`;
      navRegister.style.display='none'; navLogin.style.display='none'; navLogout.style.display='';
      navAdmin.style.display = cur.isAdmin ? '' : 'none';
    } else {
      navRegister.style.display=''; navLogin.style.display=''; navAdmin.style.display='none'; navLogout.style.display='none';
    }
    navLogout.parentNode.insertBefore(greetEl, navLogout);
    navLogout.addEventListener('click', (e)=>{ e.preventDefault(); Auth.logout(); });
  }

  // Protect pages
  if (location.pathname.endsWith('admin.html')){
    if (!cur || !cur.isAdmin){ alert('אין לך הרשאה לעמוד זה'); location.href='index.html'; }
  }
  if (location.pathname.endsWith('schedule.html')){
    if (!cur){ alert('עליך להירשם או להתחבר כדי לקבוע תורים'); location.href='login.html'; }
  }

  // Register
  const regForm = document.getElementById('registerForm');
  if (regForm){
    regForm.addEventListener('submit', async (e)=>{
      e.preventDefault();
      const d = Object.fromEntries(new FormData(regForm).entries());
      const fn = d.firstName.trim(); const ln = d.lastName.trim();
      const isAdmin = (fn === 'אלמוג' && ln === 'אסף');
      const user = {firstName:fn, lastName:ln, phone:d.phone.trim(), pin:d.pin.trim(), isAdmin};
      await Data.saveUser(user);
      localStorage.setItem('currentUser', JSON.stringify(user));
      location.href='index.html';
    });
  }

  // Login
  const loginForm = document.getElementById('loginForm');
  if (loginForm){
    loginForm.addEventListener('submit', async (e)=>{
      e.preventDefault();
      const d = Object.fromEntries(new FormData(loginForm).entries());
      try{
        const u = await Auth.login(d.phone, d.pin);
        location.href = u.isAdmin ? 'admin.html' : 'index.html';
      }catch(err){
        document.getElementById('loginStatus').textContent = err.message==='NOT_FOUND'?'משתמש לא נמצא':(err.message==='BAD_PIN'?'סיסמה שגויה':'שגיאת התחברות');
      }
    });
  }

  
// Schedule page (Month view until end-of-month, no booking for past days)
  const calendarEl = document.getElementById('scheduleGrid');
  const chosenSlotEl = document.getElementById('chosenSlot');
  const fullNameEl = document.getElementById('fullName');
  const phoneEl = document.getElementById('phone');
  if (fullNameEl && cur){
    fullNameEl.value = (cur.firstName + ' ' + (cur.lastName||'')).trim();
    phoneEl.value = cur.phone;
  }

  function fmt(t){ return t.toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}) }
  function ymd(d){ return d.toISOString().slice(0,10) }

  async function dayData(date){
    // No slots on Fri(5)/Sat(6)
    if ([5,6].includes(date.getDay())){ return {slots:[], bookings: await Data.getBookingsByDate(ymd(date))}; }
    const dateStr = ymd(date);
    const bookings = await Data.getBookingsByDate(dateStr);
    bookings.sort((a,b)=>a.start.localeCompare(b.start));
    const baseStart = new Date(date); baseStart.setHours(17,0,0,0);
    const baseEnd   = new Date(date); baseEnd.setHours(20,0,0,0);
    let offsetMin = 0, slots=[], cursor = new Date(baseStart.getTime());
    while (cursor < baseEnd){
      const shifted = new Date(baseStart.getTime() + offsetMin*60000 + (((cursor-baseStart)/60000)*60000));
      const overlap = bookings.some(b=>{ const bs=new Date(b.start), be=new Date(b.end); return shifted>=bs && shifted<be; });
      if (!overlap && shifted < baseEnd){ slots.push(new Date(shifted)); }
      cursor = new Date(cursor.getTime()+30*60000);
      const nextBoundary = new Date(baseStart.getTime() + offsetMin*60000 + (((cursor-baseStart)/60000)*60000));
      offsetMin = 10 * bookings.filter(b=>b.withCuts).filter(b=> new Date(b.start) < nextBoundary).length;
    }
    return {slots, bookings};
  }

  function startOfMonth(d){ return new Date(d.getFullYear(), d.getMonth(), 1); }
  function endOfMonth(d){ return new Date(d.getFullYear(), d.getMonth()+1, 0); }

  let selectedISO = null;

  async function renderMonth(){
    if (!calendarEl) return;
    calendarEl.innerHTML='';
    const today = new Date(); today.setHours(0,0,0,0);
    const start = startOfMonth(today);
    const end = endOfMonth(today);
    // Build calendar grid from Sunday of first week until end-of-month
    const firstDay = new Date(start);
    const weekday = firstDay.getDay(); // Sunday=0
    firstDay.setDate(firstDay.getDate()-weekday);
    const lastCell = new Date(end);
    const tail = (6 - lastCell.getDay());
    lastCell.setDate(lastCell.getDate()+tail);

    let cursor = new Date(firstDay);
    while (cursor <= lastCell){
      const dayCol = document.createElement('div');
      dayCol.className = 'day-col';
      const header = document.createElement('h3');
      header.textContent = cursor.toLocaleDateString('he-IL',{day:'2-digit', month:'2-digit', weekday:'short'});
      dayCol.appendChild(header);

      const isCurrentMonth = (cursor.getMonth()===today.getMonth());
      const isPast = cursor < today;
      if (!isCurrentMonth){
        dayCol.style.opacity = '.35';
      }

      if (!isPast && isCurrentMonth){
        const {slots, bookings} = await dayData(cursor);
        // booked list
        bookings.forEach(b=>{
          const div = document.createElement('div');
          div.className = 'slot booked';
          div.textContent = fmt(new Date(b.start))+'–'+fmt(new Date(b.end))+'';
          dayCol.appendChild(div);
        });
        // free slots
        slots.forEach(s=>{
          const btn = document.createElement('button');
          btn.className = 'slot free';
          btn.textContent = fmt(s);
          btn.addEventListener('click', ()=>{
            selectedISO = s.toISOString();
            chosenSlotEl.value = s.toLocaleString('he-IL',{dateStyle:'short', timeStyle:'short'});
            document.querySelectorAll('.slot.free.selected').forEach(x=>x.classList.remove('selected'));
            btn.classList.add('selected');
            window.scrollTo({top: document.body.scrollHeight, behavior:'smooth'});
          });
          dayCol.appendChild(btn);
        });
        if (slots.length===0 && bookings.length===0){
          const none = document.createElement('div');
          none.className = 'slot booked';
          none.textContent = 'אין משבצות זמינות';
          dayCol.appendChild(none);
        }
      } else {
        // Past day or outside month: disable booking
        const disabled = document.createElement('div');
        disabled.className = 'slot booked';
        disabled.textContent = isCurrentMonth ? 'עבר' : 'לא זמין';
        dayCol.appendChild(disabled);
      }

      calendarEl.appendChild(dayCol);
      cursor.setDate(cursor.getDate()+1);
    }
  }

  // initial render
  renderMonth();

  // Booking submit (unchanged)
  const bookingForm = document.getElementById('bookingForm');
  bookingForm && bookingForm.addEventListener('submit', async (e)=>{
    e.preventDefault();
    if (!selectedISO) return alert('בחר/י שעה פנויה');
    const name = document.getElementById('fullName').value.trim();
    const phone = document.getElementById('phone').value.trim();
    const withCuts = document.getElementById('withCuts').value === 'yes';
    const start = new Date(selectedISO); const duration = withCuts?40:30; const end = new Date(start.getTime()+duration*60000);
    const b = {name, phone, withCuts, date:selectedISO.slice(0,10), start:start.toISOString(), end:end.toISOString()};
    try{ await Data.createBooking(b); document.getElementById('bookStatus').textContent='התור נשמר!'; renderMonth(); }catch(err){ alert('השעה נתפסה עכשיו. נסו אחרת.'); }
  });
// Admin page
  const adminDate = document.getElementById('adminDate');
  const adminList = document.getElementById('adminList');
  if (adminDate){
    adminDate.valueAsDate=new Date();
    const renderAdmin = async ()=>{
      const d = adminDate.value; const arr = await Data.getBookingsByDate(d);
      adminList.innerHTML = '<ul>'+arr.map(b=>{ const s=new Date(b.start).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}); const e=new Date(b.end).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}); return `<li>${s}–${e} • ${b.name} • ${b.phone} ${b.withCuts?'• גזירות':''}</li>`; }).join('')+'</ul>';
    };
    adminDate.addEventListener('change', renderAdmin); renderAdmin();

    document.getElementById('exportJson')?.addEventListener('click', ()=>{
      const data = localStorage.getItem('barber_bookings')||'{}'; const blob = new Blob([data], {type:'application/json'});
      const url = URL.createObjectURL(blob); const a = document.getElementById('downloadLink'); a.href=url; a.download='bookings.json'; a.style.display='inline-block';
    });
    document.getElementById('exportMsg')?.addEventListener('click', async ()=>{
      const d = adminDate.value; const arr = await Data.getBookingsByDate(d);
      const dateLabel = new Date(d).toLocaleDateString('he-IL',{weekday:'long', day:'2-digit', month:'2-digit'});
      let msg = `📅 תורים ליום ${dateLabel}\n————————————\n`;
      arr.forEach(b=>{ const time=new Date(b.start).toLocaleTimeString('he-IL',{hour:'2-digit',minute:'2-digit'}); msg += `${time} — ${b.name} — ${b.phone} — ${b.withCuts?'עם גזירות':'בלי גזירות'}\n`; });
      document.getElementById('msgOutput').value = msg.trim();
      try{ await navigator.clipboard.writeText(msg.trim()); alert('ההודעה הועתקה! אפשר להדביק ב‑WhatsApp'); }catch(e){}
    });
  }
});
