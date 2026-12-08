(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const W = canvas.width, H = canvas.height;
  const hpFill = document.getElementById('hp-fill');
  const hpText = document.getElementById('hp-text');
  const message = document.getElementById('message');
  const classSelect = document.getElementById('class-select');
  const classNameHud = document.getElementById('class-name');
  const classStatus = document.getElementById('class-status');

  const CLASSES = {
    swordsman: { name:'剣士', maxCombo:3, attackSpeed:1, damage:[18,23,34], reach:27, dodge:4.2, dodgeDuration:13 },
    martial: { name:'武闘家', maxCombo:5, attackSpeed:.72, damage:[9,10,11,12,15], reach:23, dodge:10.5, dodgeDuration:13 },
    guardian: { name:'ガーディアン', maxCombo:3, attackSpeed:1.22, damage:[22,27,36], reach:53, dodge:3.36, dodgeDuration:13 }
  };
  let chosenClass = null;
  let guardHold = 0, guardActive = false, guardShield = true;
  let counterWindow = 0, pendingGuardDamage = 0, pendingGuardTimer = 0;
  let guardianDodgeActive = false;
  const input = { left:false, right:false, jump:false, attack:false, dodge:false };
  const keys = { a:'left', ArrowLeft:'left', d:'right', ArrowRight:'right', ' ':'jump', w:'jump', ArrowUp:'jump', j:'attack', k:'dodge' };
  const world = { width:1500, camera:0, time:0, shake:0, hitStop:0, kills:0, gameOver:false };
  const player = { x:70,y:180,vx:0,vy:0,w:17,h:28,hp:100,maxHp:100,face:1,onGround:false,attackTimer:0,attackCooldown:0,attackPhase:0,comboStep:0,comboWindow:0,attackHitSet:new Set(),dodgeTimer:0,invuln:0,hitFlash:0,anim:0,classId:null,guardPose:false,guardFlash:0 };
  let enemies = [];
  let particles = [];
  let attackWasDown = false, jumpWasDown = false, dodgeWasDown = false;
  let last = 0;

  function spawnEnemies() {
    enemies = [
      makeEnemy(330, 'crawler'), makeEnemy(520, 'crawler'),
      makeEnemy(760, 'brute'), makeEnemy(1010, 'crawler'),
      makeEnemy(1260, 'brute')
    ];
  }
  function makeEnemy(x,type) {
    return { x,y: type==='brute'?194:200,w:type==='brute'?25:18,h:type==='brute'?27:20,
      type,hp:type==='brute'?65:35,maxHp:type==='brute'?65:35,face:-1,vx:0,attack:0,hit:0,hurtTimer:0,stun:0,knock:0,dead:false,anim:Math.random()*5 };
  }
  spawnEnemies();

  function setMessage(text, duration=1000) {
    message.textContent = text; message.classList.add('show');
    clearTimeout(setMessage.timer); setMessage.timer = setTimeout(()=>message.classList.remove('show'),duration);
  }
  function reset() {
    player.x=70; player.y=180; player.vx=0; player.vy=0; player.hp=100;
    player.attackTimer=0; player.attackCooldown=0; player.attackPhase=0; player.comboStep=0; player.comboWindow=0; player.attackHitSet.clear(); player.dodgeTimer=0; player.invuln=0;
    guardHold=0; guardActive=false; guardShield=true; counterWindow=0; pendingGuardDamage=0; pendingGuardTimer=0; player.guardPose=false; player.guardFlash=0;
    world.camera=0; world.kills=0; world.gameOver=false; particles=[]; spawnEnemies();
    setMessage('READY',900); updateHud();
  }
  document.getElementById('restart').addEventListener('click',() => {
    if (!chosenClass) { classSelect.classList.remove('hidden'); return; }
    reset();
  });
  document.querySelectorAll('[data-class]').forEach(card => {
    card.addEventListener('click', () => {
      chosenClass = card.dataset.class;
      player.classId = chosenClass;
      classNameHud.textContent = CLASSES[chosenClass].name;
      classStatus.textContent = chosenClass === 'guardian' ? 'K長押し: GUARD / 攻撃: COUNTER' :
        chosenClass === 'martial' ? '5-HIT COMBO / LONG DODGE' : '3-HIT COMBO';
      classSelect.classList.add('hidden');
      reset();
    });
  });

  window.addEventListener('keydown', e => {
    if (keys[e.key] && !e.repeat) { input[keys[e.key]]=true; e.preventDefault(); }
    if (e.key === 'r' && world.gameOver) reset();
  });
  window.addEventListener('keyup', e => { if (keys[e.key]) input[keys[e.key]]=false; });

  document.querySelectorAll('[data-control]').forEach(btn => {
    const name = btn.dataset.control;
    const down = e => { e.preventDefault(); input[name]=true; btn.classList.add('pressed'); try { btn.setPointerCapture(e.pointerId); } catch(_){} };
    const up = e => { e.preventDefault(); input[name]=false; btn.classList.remove('pressed'); };
    btn.addEventListener('pointerdown',down);
    ['pointerup','pointercancel','lostpointercapture'].forEach(ev=>btn.addEventListener(ev,up));
  });
  window.addEventListener('blur',()=>Object.keys(input).forEach(k=>input[k]=false));

  function rects(a,b) {
    return a.x < b.x+b.w && a.x+a.w > b.x && a.y < b.y+b.h && a.y+a.h > b.y;
  }
  function burst(x,y,color,count=8) {
    for(let i=0;i<count;i++) particles.push({x,y,vx:(Math.random()-.5)*3,vy:(Math.random()-.8)*3,life:18+Math.random()*12,color,size:1+Math.random()*2});
  }
  function damageEnemy(e, amount, phase) {
    if(e.dead) return;
    e.hp -= amount;
    e.hurtTimer = 13;
    e.stun = 11 + phase * 2;
    e.knock = player.face * (phase === 3 ? 3.8 : 2.6);
    e.vx = e.knock;
    world.hitStop = Math.max(world.hitStop, phase === 3 ? 7 : 5);
    world.shake = Math.max(world.shake, phase === 3 ? 4 : 2);
    burst(e.x+e.w/2,e.y+e.h/2, phase===3 ? '#fff0bd' : '#f3bd78', phase===3 ? 15 : 9);
    if(e.hp<=0) {
      e.hp=0; e.dead=true; world.kills++;
      burst(e.x+e.w/2,e.y+e.h/2,'#d86b68',18);
    }
  }
  function update(dt) {
    const rawS=dt/16.667;
    world.time+=rawS;
    if(world.hitStop>0) {
      world.hitStop=Math.max(0,world.hitStop-rawS);
      updateParticles(rawS*.15);
      return;
    }
    const s=rawS;
    if(world.gameOver) { updateParticles(s); return; }
    player.anim+=s;
    player.attackCooldown=Math.max(0,player.attackCooldown-s);
    player.attackTimer=Math.max(0,player.attackTimer-s);
    player.comboWindow=Math.max(0,player.comboWindow-s);
    player.dodgeTimer=Math.max(0,player.dodgeTimer-s);
    player.invuln=Math.max(0,player.invuln-s);
    player.hitFlash=Math.max(0,player.hitFlash-s); player.guardFlash=Math.max(0,player.guardFlash-s);

    const move=(input.right?1:0)-(input.left?1:0);
    if(move && player.dodgeTimer<=0) { player.vx=move*1.65; if(player.attackTimer<=0) player.face=move; }
    else if(player.dodgeTimer<=0) player.vx*=Math.pow(.72,s);

    const cfg = chosenClass ? CLASSES[chosenClass] : CLASSES.swordsman;

    // Guardian: tap K to dodge; holding K for 0.5s enters guard.
    // Other classes dodge immediately. Guardian's guard pose persists until K is released,
    // even after its one-hit shield has been consumed.
    if (chosenClass === 'guardian') {
      if (input.dodge) {
        guardHold += s;
        if (guardHold >= 30 && player.dodgeTimer <= 0) {
          guardActive = true;
          player.guardPose = true;
          player.vx *= Math.pow(.55,s);
        }
      } else {
        if (dodgeWasDown && !guardActive && guardHold < 30 && player.dodgeTimer <= 0) {
          player.dodgeTimer = cfg.dodgeDuration;
          player.invuln = 15;
          player.vx = player.face * cfg.dodge;
          player.attackTimer=0; player.comboWindow=0; player.comboStep=0; player.attackHitSet.clear();
          burst(player.x+8,player.y+20,'#a9a0c5',5);
        }
        guardActive = false;
        player.guardPose = false;
        guardHold = 0;
        guardShield = true;
        counterWindow = 0;
        if (pendingGuardDamage > 0) {
          player.hp -= pendingGuardDamage;
          pendingGuardDamage = 0;
          player.hitFlash=8; player.invuln=25; updateHud();
          if (player.hp<=0) { player.hp=0; world.gameOver=true; setMessage('YOU DIED  -  PRESS RESTART',5000); }
        }
      }
    } else if (input.dodge && !dodgeWasDown && player.dodgeTimer<=0) {
      player.dodgeTimer=cfg.dodgeDuration; player.invuln=17; player.vx=player.face*cfg.dodge;
      player.attackTimer=0; player.comboWindow=0; player.comboStep=0; player.attackHitSet.clear();
      burst(player.x+8,player.y+20,'#a9a0c5',5);
    }
    if (counterWindow > 0) counterWindow = Math.max(0,counterWindow-s);
    if (pendingGuardTimer > 0) {
      pendingGuardTimer = Math.max(0,pendingGuardTimer-s);
      if (pendingGuardTimer === 0 && pendingGuardDamage > 0) {
        player.hp -= pendingGuardDamage; pendingGuardDamage=0;
        player.hitFlash=8; player.invuln=25; updateHud();
        if (player.hp<=0) { player.hp=0; world.gameOver=true; setMessage('YOU DIED  -  PRESS RESTART',5000); }
      }
    }
    if(input.jump && !jumpWasDown && player.onGround) { player.vy=-5.5; player.onGround=false; }

    // Guardian counter: after a guarded enemy strike, attack during the short counter window.
    if (chosenClass === 'guardian' && guardActive && input.attack && !attackWasDown && counterWindow > 0) {
      if (pendingGuardDamage > 0) { pendingGuardDamage=0; pendingGuardTimer=0; }
      counterWindow=0;
      player.attackPhase=4; player.attackTimer=18; player.attackCooldown=18;
      player.attackHitSet.clear(); player.vx*=.25;
      player.invuln=Math.max(player.invuln,12);
      burst(player.x+player.w/2+player.face*24,player.y+13,'#d9f2ff',18);
      setMessage('COUNTER!',550);
    } else if(input.attack && !attackWasDown && player.attackCooldown<=0 && player.dodgeTimer<=0 && !(chosenClass==='guardian' && guardActive)) {
      if(player.comboWindow>0 && player.comboStep<cfg.maxCombo) player.comboStep++;
      else player.comboStep=1;
      player.attackPhase=player.comboStep;
      player.attackTimer=chosenClass==='martial'?10:14;
      player.attackCooldown=Math.max(5,9*cfg.attackSpeed);
      player.comboWindow=0;
      player.attackHitSet.clear();
      player.vx*=.55;
      burst(player.x+player.w/2+player.face*12,player.y+15,player.comboStep===cfg.maxCombo?'#fff0bd':'#f4d18c',player.comboStep===cfg.maxCombo?8:4);
    }
    if(player.attackTimer>0 && player.attackTimer<=5 && player.comboStep<cfg.maxCombo) player.comboWindow=chosenClass==='martial'?7:8;
    attackWasDown=input.attack; jumpWasDown=input.jump; dodgeWasDown=input.dodge;

    player.x+=player.vx*s;
    player.x=Math.max(8,Math.min(world.width-player.w-8,player.x));
    player.vy+=.28*s; player.y+=player.vy*s;
    const floor=220-player.h;
    if(player.y>=floor) { player.y=floor; player.vy=0; player.onGround=true; } else player.onGround=false;

    // Active frames only; each enemy can be struck once per swing.
    if(player.attackTimer<=11 && player.attackTimer>=4) {
      const isCounter = player.attackPhase===4;
      const reach = isCounter ? cfg.reach*2 : (chosenClass==='guardian' ? cfg.reach : (player.attackPhase===cfg.maxCombo ? cfg.reach+7 : cfg.reach));
      const hitbox={x:player.face>0?player.x+player.w:player.x-reach,y:player.y+3,w:reach,h:24};
      enemies.forEach((e,index)=>{
        if(!e.dead && !player.attackHitSet.has(index) && rects(hitbox,e)) {
          player.attackHitSet.add(index);
          let damage;
          if (isCounter) damage = (cfg.damage[0] || 22) * 3;
          else damage = cfg.damage[Math.min(player.attackPhase-1,cfg.damage.length-1)];
          damageEnemy(e,damage,isCounter?3:player.attackPhase);
        }
      });
    }

    // Martial artist's evasive roll damages enemies it passes through (1.5x basic hit).
    if (chosenClass==='martial' && player.dodgeTimer>0) {
      const rollBox={x:player.x-2,y:player.y+2,w:player.w+4,h:player.h-2};
      enemies.forEach((e,index)=>{
        if(!e.dead && !player.attackHitSet.has('roll'+index) && rects(rollBox,e)) {
          player.attackHitSet.add('roll'+index);
          damageEnemy(e,Math.round(CLASSES.martial.damage[0]*1.5),2);
        }
      });
    }

    enemies.forEach(e=>{
      if(e.dead) return;
      e.anim+=s; e.hit=Math.max(0,e.hit-s); e.hurtTimer=Math.max(0,e.hurtTimer-s);
      e.stun=Math.max(0,e.stun-s); e.attack=Math.max(0,e.attack-s);
      const dx=(player.x-e.x);
      if(e.stun>0) e.vx*=Math.pow(.82,s);
      else if(Math.abs(dx)<180) {
        e.face=dx<0?-1:1;
        if(Math.abs(dx)>23) e.vx=e.face*(e.type==='brute'?.55:.8);
        else {
          e.vx*=.7;
          if(e.attack<=0 && player.invuln<=0 && rects(player,e)) {
            const incoming = e.type==='brute'?13:8;
            let blocked = false;
            if (chosenClass==='guardian' && guardActive) {
              if (guardShield) {
                guardShield=false;
                blocked=true;
                counterWindow=34;
                player.guardFlash=12;
                burst(player.x+8,player.y+12,'#bcecff',12);
                setMessage('SHIELD BREAK',500);
              } else {
                // Damage is held briefly: a successful counter in this window cancels it.
                pendingGuardDamage = incoming;
                pendingGuardTimer = 20;
                counterWindow = 20;
                player.guardFlash=8;
                burst(player.x+8,player.y+12,'#e7a2a2',7);
              }
            }
            if (!blocked && !(chosenClass==='guardian' && guardActive && pendingGuardDamage>0)) {
              player.hp-=incoming; player.hitFlash=8; player.invuln=35;
              player.vx=-e.face*2.2; player.vy=-1.5;
            }
            e.attack=55;
            world.hitStop=5; world.shake=3;
            if (!blocked) burst(player.x+8,player.y+12,'#e46c6c',8);
            updateHud();
            if(player.hp<=0) { player.hp=0; world.gameOver=true; setMessage('YOU DIED  -  PRESS RESTART',5000); }
          }
        }
      } else e.vx*=.8;
      e.x+=e.vx*s; e.x=Math.max(0,Math.min(world.width-e.w,e.x));
    });
    world.camera=Math.max(0,Math.min(world.width-W,player.x-W*.38));
    world.shake=Math.max(0,world.shake-s);
    updateParticles(s); updateHud();
    if(enemies.every(e=>e.dead)) { world.gameOver=true; setMessage('AREA CLEARED!',5000); }
  }
  function updateParticles(s) {
    particles=particles.filter(p=>p.life>0);
    particles.forEach(p=>{p.x+=p.vx*s;p.y+=p.vy*s;p.vy+=.08*s;p.life-=s;});
  }
  function updateHud() {
    hpFill.style.width=(player.hp/player.maxHp*100)+'%';
    const extra = chosenClass==='guardian' ? (guardShield?'SHIELD READY':'SHIELD DOWN') : chosenClass==='martial' ? '5 HIT' : '3 HIT';
    hpText.textContent=`${player.hp} / ${player.maxHp}   ・   KILLS ${world.kills}/${enemies.length}   ・   ${extra}`;
  }

  function pixelRect(x,y,w,h,color) { ctx.fillStyle=color; ctx.fillRect(Math.round(x),Math.round(y),w,h); }
  function drawBackground() {
    const g=ctx.createLinearGradient(0,0,0,H); g.addColorStop(0,'#171522');g.addColorStop(.65,'#24202c');g.addColorStop(1,'#100f18');
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    // distant arches and pillars
    for(let i=0;i<9;i++){
      const x=((i*105-world.camera*.28)%650+650)%650-35;
      ctx.fillStyle='#24212f';ctx.fillRect(x,55,34,150);
      ctx.fillStyle='#302a38';ctx.fillRect(x-5,50,44,9);
      ctx.fillStyle='#171622';ctx.fillRect(x+8,75,18,75);
      ctx.fillStyle='#3c3040';ctx.fillRect(x+14,88,2,45);
    }
    // faint glowing crystals
    for(let i=0;i<12;i++){
      const x=((i*73-world.camera*.55)%560+560)%560;
      pixelRect(x,145+(i%3)*12,3,8,i%2?'#79506a':'#59617a');
      pixelRect(x+1,141+(i%3)*12,1,4,'#b17b8c');
    }
    // floor
    pixelRect(0,220,W,50,'#17131c');
    for(let x=-((world.camera*1.2)%32);x<W;x+=32){
      pixelRect(x,220,30,3,'#5b4850');pixelRect(x+3,225,11,2,'#342a37');
      pixelRect(x+17,238,10,2,'#2c2531');pixelRect(x+5,252,5,2,'#40313b');
    }
    // wall cracks
    for(let i=0;i<8;i++){let x=((i*91-world.camera*.9)%500+500)%500;pixelRect(x,190,1,17,'#4a3945');pixelRect(x+1,204,5,1,'#4a3945');}
  }
  function drawPlayer() {
    const x=Math.round(player.x-world.camera), y=Math.round(player.y);
    if(player.invuln>0 && Math.floor(world.time/3)%2===0) return;
    ctx.save();
    if(player.face<0){ctx.translate(x+player.w,y);ctx.scale(-1,1);}else ctx.translate(x,y);
    const bob=player.onGround?Math.sin(player.anim*.22)*1:0;
    const attacking=player.attackTimer>0, phase=player.attackPhase;
    const progress=attacking?(18-player.attackTimer)/18:0;
    if (chosenClass==='guardian' && player.guardPose) {
      pixelRect(0,8,5,16,'#8a9ca8'); pixelRect(0,7,6,3,'#d6e4e9');
      pixelRect(14,4,3,19,'#9aaab7'); pixelRect(12,4,7,3,'#d8e7ec');
    }
    const crouch=attacking && phase===3 ? 3 : 0;
    ctx.globalAlpha=.35;pixelRect(-3,player.h-1,24,3,'#05050a');ctx.globalAlpha=1;
    const lean=attacking?(phase===1?1:phase===2?-1:2):0;
    pixelRect(3+lean,11+bob+crouch,12,14-crouch,'#49334a');
    pixelRect(2+lean,17+bob,4,9,'#2a2637');pixelRect(13+lean,17+bob,4,8,'#302638');
    pixelRect(4+lean,7+bob+crouch,11,8,'#c5b5a7');pixelRect(5+lean,5+bob+crouch,10,5,'#e0d2bd');
    pixelRect(4+lean,3+bob+crouch,12,7,'#282637');pixelRect(7+lean,7+bob+crouch,8,4,'#d6b18b');pixelRect(12+lean,8+bob+crouch,3,2,'#e6c56f');
    pixelRect(4+lean,22+bob,11,2,'#b58a54');pixelRect(3+lean,25+bob,6,3,'#191923');pixelRect(12+lean,25+bob,5,3,'#191923');
    let sx=16,sy=12+bob,sw=2,sh=13;
    if (chosenClass==='martial') { sx=15; sy=14+bob; sw=5; sh=4; }
    if (chosenClass==='guardian') { sx=18; sy=7+bob; sw=2; sh=18; }
    if(attacking){
      if(phase===1){sx=14+progress*5;sy=5+progress*10;sh=15;}
      if(phase===2){sx=10+progress*10;sy=17-progress*8;sh=14;}
      if(phase===3){sx=18+progress*5;sy=2+progress*13;sh=18;sw=3;}
      if(chosenClass==='martial'){ sx=15+progress*3; sy=12+((phase%2)*3); sw=6; sh=5; }
      if(chosenClass==='guardian' && phase!==4){ sx=18+progress*8; sy=5+progress*8; sw=2; sh=22; }
      if(phase===4){ sx=18+progress*10; sy=1; sw=3; sh=24; }
    }
    if (chosenClass!=='martial') pixelRect(sx,sy,sw,sh,phase===3||phase===4?'#fff0bd':'#b7c5d0');
    else pixelRect(sx,sy,sw,sh,'#d7b58a');
    pixelRect(sx-1,sy-1,sw+2,2,'#e4d7ba');pixelRect(sx,sy+sh,2,3,'#8e654b');
    if(attacking && player.attackTimer<11){
      const alpha=Math.min(1,(11-player.attackTimer)/3)*Math.min(1,player.attackTimer/3);
      ctx.globalAlpha=.9*alpha;ctx.strokeStyle=phase===3?'#fff0bd':'#f6d99d';ctx.lineWidth=phase===3?4:2.5;
      ctx.beginPath();ctx.arc(17,14+bob,phase===3?24:18,-.8,.8);ctx.stroke();
      ctx.globalAlpha=alpha*.7;ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.beginPath();ctx.arc(17,14+bob,phase===3?28:21,-.65,.65);ctx.stroke();
    }
    ctx.restore();
  }
  function drawEnemy(e) {
    if(e.dead)return;
    const x=Math.round(e.x-world.camera),y=Math.round(e.y);
    ctx.save(); if(e.face<0){ctx.translate(x+e.w,y);ctx.scale(-1,1);}else ctx.translate(x,y);
    const hurt=e.hurtTimer>0; const squash=hurt?Math.max(.68,1-e.hurtTimer*.018):1;
    if(hurt && Math.floor(e.hurtTimer/2)%2===0) ctx.globalAlpha=.42;
    ctx.translate(0,(1-squash)*e.h); ctx.scale(1,squash);
    if(e.type==='brute'){
      pixelRect(2,5,21,20,'#51404b');pixelRect(0,9,25,14,'#6d4a4c');
      pixelRect(4,2,17,8,'#79605a');pixelRect(5,7,5,3,'#f0bd72');pixelRect(16,7,5,3,'#f0bd72');
      pixelRect(1,0,5,5,'#b58b70');pixelRect(19,0,5,5,'#b58b70');
      pixelRect(4,23,6,4,'#292431');pixelRect(16,23,6,4,'#292431');
    } else {
      pixelRect(2,7,14,12,'#4b5063');pixelRect(0,10,18,9,'#69748a');
      pixelRect(4,5,9,5,'#8b93a0');pixelRect(5,10,3,3,'#f2bd76');pixelRect(12,10,3,3,'#f2bd76');
      pixelRect(2,18,5,3,'#282936');pixelRect(12,18,5,3,'#282936');
    }
    if(hurt) { pixelRect(e.w/2-2,2,4,2,'#fff0bd'); pixelRect(e.w/2+5,5,2,2,'#f3bd78'); }
    ctx.restore();
    // tiny enemy hp bar
    pixelRect(x,y-5,e.w,2,'#251e2b');pixelRect(x,y-5,Math.max(0,e.w*e.hp/e.maxHp),2,'#c66a68');
  }
  function draw() {
    ctx.save();
    if(world.shake>0) ctx.translate((Math.random()-.5)*world.shake,(Math.random()-.5)*world.shake);
    drawBackground();
    // atmospheric foreground silhouettes
    for(let i=0;i<6;i++){let x=((i*130-world.camera*1.1)%650+650)%650-20;pixelRect(x,204,7,16,'#100f18');pixelRect(x+2,198,3,7,'#100f18');}
    enemies.forEach(drawEnemy);drawPlayer();
    if (chosenClass==='guardian' && player.guardPose) {
      ctx.globalAlpha=.35; ctx.strokeStyle=player.guardFlash>0?'#ffffff':'#9ed9eb'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(Math.round(player.x-world.camera+8),Math.round(player.y+14),20,-1.25,1.25); ctx.stroke(); ctx.globalAlpha=1;
      ctx.fillStyle='#d9eef5'; ctx.font='bold 7px system-ui'; ctx.textAlign='center';
      ctx.fillText(guardShield?'GUARD / SHIELD':'GUARD / COUNTER READY',Math.round(player.x-world.camera+8),Math.round(player.y-10));
    }
    if(player.comboWindow>0 && player.comboStep<3) { ctx.fillStyle='#f1d39c';ctx.font='bold 7px system-ui';ctx.textAlign='center';ctx.fillText(`COMBO ${player.comboStep}  ›`,Math.round(player.x-world.camera+8),Math.round(player.y-9)); }
    particles.forEach(p=>{ctx.globalAlpha=Math.max(0,p.life/20);pixelRect(p.x-world.camera,p.y,p.size,p.size,p.color);});ctx.globalAlpha=1;
    if (chosenClass==='guardian' && counterWindow>0) {
      ctx.fillStyle='#d8efff'; ctx.font='bold 10px system-ui'; ctx.textAlign='center';
      ctx.fillText('PRESS ATTACK: COUNTER',W/2,H-15);
    }
    // vignette
    const v=ctx.createLinearGradient(0,0,0,H);v.addColorStop(0,'#08071166');v.addColorStop(.5,'#08071100');v.addColorStop(1,'#08071177');ctx.fillStyle=v;ctx.fillRect(0,0,W,H);
    ctx.restore();
  }
  function loop(t) {
    const dt=Math.min(32,t-(last||t));last=t;
    update(dt);draw();requestAnimationFrame(loop);
  }
  classSelect.classList.remove('hidden'); setMessage('CHOOSE CLASS',1500); updateHud(); requestAnimationFrame(loop);
})();
