const canvas = document.querySelector('canvas');
const c = canvas.getContext('2d');

canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

c.fillRect(0, 0, canvas.width, canvas.height);

const gravity = 0.7;
let gameStarted = false;
let countdown = 5;
let interactionHappened = false;
let gamePaused = false;
let pauseMenuOpen = false;
let gameOver = false;
let settingsOrigin = null;
let pauseAudioState = null;

// Ajustar canvas no resize
window.addEventListener('resize', () => {
    // Respect resolution scale if set
    const scale = parseFloat(gameSettings.graphics.resolution || "1.0");
    canvas.width = window.innerWidth * scale;
    canvas.height = window.innerHeight * scale;
    
    // Scale context to match logical size if we were doing internal resolution
    // But for now, we just resize the canvas. Physics bounds depend on canvas.width/height.
    // So if resolution < 1.0, the world gets smaller.
    // To fix this without complex refactor, we just keep canvas size = window size
    // and use scale() for drawing? No, that's complex.
    // Let's stick to window size for now and ignore resolution scaling in resize for simplicity,
    // OR we implement it fully.
    // Let's implement simple resolution scaling:
    if (scale !== 1.0) {
        // If we want lower resolution but same world size, we need to:
        // 1. Set canvas.width to low res
        // 2. Set context.scale to (low_res / high_res) -> NO.
        // The simplest "Internal Resolution" in canvas is:
        // canvas.width = logicalWidth * scale
        // canvas.height = logicalHeight * scale
        // ctx.scale(scale, scale)
        // AND we must keep using logicalWidth for physics.
        // Given existing code uses canvas.width directly for physics, changing canvas.width BREAKS physics.
        // So we CANNOT change canvas.width for resolution unless we change all physics refs to 'window.innerWidth'.
        // So I will IGNORE resolution in resize for now to prevent breaking game, 
        // and only use it for initial setup or if I refactor physics.
        // Reverting to safe window size:
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    } else {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }
    
    if (shop) {
        shop.position.x = 600 * (window.innerWidth / 1024);
        shop.position.y = 128 * (window.innerHeight / 576);
    }
});

// --- Classes ---

const particles = [];

class Particle {
    constructor({ position, velocity, radius, color, fades = true }) {
        this.position = position;
        this.velocity = velocity;
        this.radius = radius;
        this.color = color;
        this.opacity = 1;
        this.fades = fades;
    }

    draw() {
        c.save();
        c.globalAlpha = this.opacity;
        c.beginPath();
        c.arc(this.position.x, this.position.y, this.radius, 0, Math.PI * 2, false);
        c.fillStyle = this.color;
        c.fill();
        c.restore();
    }

    update() {
        this.draw();
        this.position.x += this.velocity.x;
        this.position.y += this.velocity.y;
        this.velocity.y += gravity * 0.5; // Slight gravity for particles

        if (this.fades) this.opacity -= 0.02;
    }
}

class Sprite {
    constructor({ position, imageSrc, scale = 1, framesMax = 1, offset = { x: 0, y: 0 }, imageFacesLeft = false }) {
        this.position = position;
        this.width = 50;
        this.height = 150;
        this.image = new Image();
        this.image.src = imageSrc;
        this.scale = scale;
        this.framesMax = framesMax;
        this.framesCurrent = 0;
        this.framesElapsed = 0;
        this.framesHold = 10;
        this.offset = offset;
        this.facingRight = true;
        this.imageFacesLeft = imageFacesLeft;
    }

    draw() {
        c.save();
        // Flip se:
        // 1. Imagem olha p/ dir (!imageFacesLeft) e queremos esq (!facingRight)
        // 2. Imagem olha p/ esq (imageFacesLeft) e queremos dir (facingRight)
        if (this.facingRight === this.imageFacesLeft) {
            c.translate(this.position.x + this.width / 2, this.position.y + this.height / 2);
            c.scale(-1, 1);
            c.translate(-(this.position.x + this.width / 2), -(this.position.y + this.height / 2));
        }

        c.drawImage(
            this.image,
            this.framesCurrent * (this.image.width / this.framesMax),
            0,
            this.image.width / this.framesMax,
            this.image.height,
            this.position.x - this.offset.x,
            this.position.y - this.offset.y,
            (this.image.width / this.framesMax) * this.scale,
            this.image.height * this.scale
        );
        c.restore();
    }

    animateFrames() {
        this.framesElapsed++;

        if (this.framesElapsed % this.framesHold === 0) {
            if (this.framesCurrent < this.framesMax - 1) {
                this.framesCurrent++;
            } else {
                this.framesCurrent = 0;
            }

            // Som de passos ao correr (apenas para Fighters)
            if (this.sprites && this.audio && this.sprites.run && this.image === this.sprites.run.image && (this.framesCurrent === 0 || this.framesCurrent === 4)) {
                 this.audio.run.currentTime = 0;
                 this.audio.run.play().catch(() => {});
            }
        }
    }

    update() {
        this.draw();
        this.animateFrames();
    }
}

class Fighter extends Sprite {
    constructor({
        position,
        velocity,
        color = 'red',
        imageSrc,
        scale = 1,
        framesMax = 1,
        offset = { x: 0, y: 0 },
        sprites,
        attackBox = { offset: {}, width: undefined, height: undefined },
        imageFacesLeft = false
    }) {
        super({
            position,
            imageSrc,
            scale,
            framesMax,
            offset,
            imageFacesLeft
        });

        this.velocity = velocity;
        this.width = 50;
        this.height = 150;
        this.lastKey;
        this.attackBox = {
            position: {
                x: this.position.x,
                y: this.position.y
            },
            offset: attackBox.offset,
            width: attackBox.width,
            height: attackBox.height
        };
        this.color = color;
        this.isAttacking;
        this.health = 100;
        this.framesCurrent = 0;
        this.framesElapsed = 0;
        this.framesHold = 10; // Aumentado de 5 para 10 para desacelerar animação
        this.sprites = sprites;
        this.dead = false;
        this.isDodging = false;
        
        // Cooldowns e Estados de Combate
        this.lastAttackTime = 0;
        this.attackCooldown = 500; // 0.5s cooldown
        
        this.isDefending = false;
        this.lastDefenseTime = 0;
        this.defenseCooldown = 1000; // Dobro do ataque (1.0s)
        this.defenseDuration = 500; // 0.5s janela de defesa
        
        this.canCounter = false;
        this.counterWindow = 1000; // 1s para contra-atacar
        this.counterMultiplier = 2.0; // Dano dobrado no contra-ataque

        // Stamina
        this.maxStamina = 100;
        this.stamina = 100;
        this.staminaRegenRate = 0.5;
        this.staminaCosts = {
            jump: 20,
            attack: 10,
            dodge: 30, // Agora 'Defesa'
            defense: 20
        };

        // Audio
        this.audio = {
            jump: new Audio('./audio/jump.wav'),
            attack: new Audio('./audio/attack.wav'),
            hit: new Audio('./audio/hit.wav'),
            run: new Audio('./audio/run.wav'),
            backgroundMusic: new Audio('./audio/music.ogg'),
            ambience: new Audio('./audio/ambience.ogg')
        };
        
        // Volume adjustment (Tranquilo e baixo)
        this.audio.jump.volume = 0.1;
        this.audio.attack.volume = 0.1;
        this.audio.hit.volume = 0.1;
        this.audio.run.volume = 0.05; // Muito baixo para passos
        this.audio.backgroundMusic.volume = 0.15;
        this.audio.backgroundMusic.loop = true;
        this.audio.ambience.volume = 0.1;
        this.audio.ambience.loop = true;

        // Carregar todas as sprites
        for (const sprite in this.sprites) {
            sprites[sprite].image = new Image();
            sprites[sprite].image.src = sprites[sprite].imageSrc;
        }
    }

    draw() {
        super.draw();
        
        // Visual de Defesa (Escudo)
        if (this.isDefending) {
            c.save();
            c.shadowColor = 'rgba(0, 191, 255, 1)';
            c.shadowBlur = 20;
            c.strokeStyle = 'rgba(0, 191, 255, 0.8)'; // Deep Sky Blue
            c.lineWidth = 4;
            c.beginPath();
            c.arc(
                this.position.x + this.width / 2, 
                this.position.y + this.height / 2, 
                60, // Raio
                0, 
                2 * Math.PI
            );
            c.stroke();
            
            // Brilho interno
            c.fillStyle = 'rgba(0, 191, 255, 0.2)';
            c.fill();
            c.restore();
        }
    }

    update() {
        this.draw();
        if (!this.dead) this.animateFrames();

        // Se o jogo não começou, fixar no chão
        const groundOffset = 96 * (canvas.height / 576);
        if (!gameStarted) {
            this.velocity.y = 0;
            this.velocity.x = 0;
            this.position.y = canvas.height - groundOffset - this.height;
            // Garantir que a animação seja idle
            if (this.switchSprite) this.switchSprite('idle');
            return;
        }

        // Attack box - ajustar direção
        if (this.facingRight) {
             this.attackBox.position.x = this.position.x + this.attackBox.offset.x;
        } else {
             // Inverter offset X do ataque quando virado para esquerda
             // offset.x original é 100. Width do player é 50.
             // Precisamos recalcular para bater atrás (que agora é frente)
             // Simplesmente espelhar a caixa relativa ao centro
             this.attackBox.position.x = this.position.x - this.attackBox.offset.x - this.attackBox.width + this.width;
        }
        
        this.attackBox.position.y = this.position.y + this.attackBox.offset.y;

        // Desenhar Hitbox para debug (opcional, remova depois)
        // c.fillStyle = 'rgba(0, 255, 0, 0.2)';
        // c.fillRect(this.position.x, this.position.y, this.width, this.height);
        // if (this.isAttacking) {
        //    c.fillStyle = 'rgba(255, 0, 0, 0.2)';
        //    c.fillRect(this.attackBox.position.x, this.attackBox.position.y, this.attackBox.width, this.attackBox.height);
        // }

        // Física
        this.position.x += this.velocity.x;
        this.position.y += this.velocity.y;

        // Gravidade
        const groundOffsetPhysics = 96 * (canvas.height / 576);
        if (this.position.y + this.height + this.velocity.y >= canvas.height - groundOffsetPhysics) {
            this.velocity.y = 0;
            this.position.y = canvas.height - groundOffsetPhysics - this.height; // Chão ajustado visualmente
        } else {
            this.velocity.y += gravity;
        }

        // Regeneração de Estamina
        if (this.stamina < this.maxStamina && !this.dead) {
            this.stamina += this.staminaRegenRate;
            if (this.stamina > this.maxStamina) this.stamina = this.maxStamina;
        }
    }

    attack() {
        const now = Date.now();
        // Verifica Cooldown
        if (now - this.lastAttackTime < this.attackCooldown) return;

        if (this.stamina >= this.staminaCosts.attack && !this.dead) {
            
            // Lógica de Contra-Ataque
            if (this.canCounter) {
                console.log("COUNTER ATTACK!");
                this.framesHold = 2; // Ataque super rápido
                this.attackBox.damageMultiplier = this.counterMultiplier;
                this.canCounter = false; // Consome o counter
                // Resetar velocidade de animação após o ataque (handled in animateFrames or manually reset later)
                setTimeout(() => { this.framesHold = 10; this.attackBox.damageMultiplier = 1; }, 500);
            } else {
                this.framesHold = 10; // Normal
                this.attackBox.damageMultiplier = 1;
            }

            this.switchSprite('attack1');
            this.isAttacking = true;
            this.stamina -= this.staminaCosts.attack;
            this.audio.attack.play();
            this.lastAttackTime = now;
        }
    }

    defend() {
        const now = Date.now();
        if (now - this.lastDefenseTime < this.defenseCooldown && !this.canCounter) return;

        if (this.stamina >= this.staminaCosts.defense && !this.dead) {
            this.isDefending = true;
            this.stamina -= this.staminaCosts.defense;
            this.lastDefenseTime = now;
            
            // Visual/Estado de defesa
            this.velocity.x = 0; // Para de mover ao defender
            this.switchSprite('defend');
            
            // Janela de defesa ativa
            setTimeout(() => {
                this.isDefending = false;
            }, this.defenseDuration);
        }
    }

    takeHit(damage = 20) {
        // Se estiver defendendo (Parry/Block)
        if (this.isDefending) {
            console.log("BLOCKED / PARRIED!");
            showHitFeedback(this.position.x + this.width / 2, this.position.y, "BLOCKED", "blocked");
            // Efeito sonoro de bloqueio (se tiver)
            // Habilitar Contra-Ataque
            this.canCounter = true;
            this.isDefending = false; // Reseta defesa para permitir ataque imediato
            
            // Janela de oportunidade para contra-ataque
            setTimeout(() => {
                this.canCounter = false;
            }, this.counterWindow);
            return; // NÃO TOMA DANO
        }

        if (this.isDodging) return; // Invencibilidade na esquiva (se ainda existir)

        this.health -= damage;
        this.audio.hit.play();
        
        // Visual Feedback
        const isCritical = damage > 20; // Exemplo de critico
        showHitFeedback(this.position.x + this.width / 2, this.position.y, damage, isCritical ? "critical" : "hit");

        if (this.health <= 0) {
            this.switchSprite('death');
        } else {
            this.switchSprite('takeHit');
        }
    }

    jump() {
        if (this.velocity.y === 0 && this.stamina >= this.staminaCosts.jump && !this.dead) {
            this.velocity.y = -20;
            this.stamina -= this.staminaCosts.jump;
            this.audio.jump.play();
        }
    }

    dodge(direction) {
        if (this.stamina >= this.staminaCosts.dodge && !this.dead) {
            this.stamina -= this.staminaCosts.dodge;
            this.velocity.x = direction * 15;
            this.isDodging = true;
            setTimeout(() => {
                this.isDodging = false;
            }, 500); // 0.5s de invencibilidade/esquiva
        }
    }

    switchSprite(sprite) {
        // Se estiver morto, não troca mais de sprite (exceto se for a animação de morte rodando)
        if (this.image === this.sprites.death.image) {
            if (this.framesCurrent === this.sprites.death.framesMax - 1)
                this.dead = true;
            return;
        }

        // Sobrescrever animações (ataque e hit têm prioridade sobre tudo)
        if (this.isDefending && sprite !== 'defend') return;

        if (
            this.image === this.sprites.attack1.image &&
            this.framesCurrent < this.sprites.attack1.framesMax - 1
        ) return;

        if (
            this.image === this.sprites.takeHit.image &&
            this.framesCurrent < this.sprites.takeHit.framesMax - 1
        ) return;

        switch (sprite) {
            case 'idle':
                if (this.image !== this.sprites.idle.image) {
                    this.image = this.sprites.idle.image;
                    this.framesMax = this.sprites.idle.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'run':
                if (this.image !== this.sprites.run.image) {
                    this.image = this.sprites.run.image;
                    this.framesMax = this.sprites.run.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'jump':
                if (this.image !== this.sprites.jump.image) {
                    this.image = this.sprites.jump.image;
                    this.framesMax = this.sprites.jump.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'fall':
                if (this.image !== this.sprites.fall.image) {
                    this.image = this.sprites.fall.image;
                    this.framesMax = this.sprites.fall.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'attack1':
                if (this.image !== this.sprites.attack1.image) {
                    this.image = this.sprites.attack1.image;
                    this.framesMax = this.sprites.attack1.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'takeHit':
                if (this.image !== this.sprites.takeHit.image) {
                    this.image = this.sprites.takeHit.image;
                    this.framesMax = this.sprites.takeHit.framesMax;
                    this.framesCurrent = 0;
                }
                break;
            case 'death':
                if (this.image !== this.sprites.death.image) {
                    this.image = this.sprites.death.image;
                    this.framesMax = this.sprites.death.framesMax;
                    this.framesCurrent = 0;
                }
                break;
        }
    }
}

// --- Setup do Jogo ---

const background = new Sprite({
    position: { x: 0, y: 0 },
    imageSrc: './img/background.png'
});
// Forçar background a cobrir a tela desenhando manualmente ou escalando
// Vamos sobrescrever o draw do background instance ou ajustar no loop
background.draw = function() {
    c.drawImage(this.image, 0, 0, canvas.width, canvas.height);
}

const shop = new Sprite({
    position: { x: 600, y: 128 },
    imageSrc: './img/shop.png',
    scale: 2.75,
    framesMax: 6
});

const player = new Fighter({
    position: { x: 100, y: 0 },
    velocity: { x: 0, y: 0 },
    offset: { x: 0, y: 0 },
    imageSrc: './img/samuraiMack/Idle.png',
    framesMax: 8,
    scale: 2.5,
    offset: { x: 215, y: 157 },
    sprites: {
        idle: { imageSrc: './img/samuraiMack/Idle.png', framesMax: 8 },
        run: { imageSrc: './img/samuraiMack/Run.png', framesMax: 8 },
        jump: { imageSrc: './img/samuraiMack/Jump.png', framesMax: 2 },
        fall: { imageSrc: './img/samuraiMack/Fall.png', framesMax: 2 },
        attack1: { imageSrc: './img/samuraiMack/Attack1.png', framesMax: 6 },
        takeHit: { imageSrc: './img/samuraiMack/TakeHit.png', framesMax: 4 },
        death: { imageSrc: './img/samuraiMack/Death.png', framesMax: 6 }
    },
    attackBox: {
        offset: { x: 60, y: 50 },
        width: 140,
        height: 50
    }
});

const enemy = new Fighter({
    position: { x: canvas.width - 200, y: 100 },
    velocity: { x: 0, y: 0 },
    color: 'blue',
    offset: { x: -50, y: 0 },
    imageSrc: './img/kenji/Idle.png',
    framesMax: 4,
    scale: 2.5,
    offset: { x: 215, y: 167 },
    imageFacesLeft: true,
    sprites: {
        idle: { imageSrc: './img/kenji/Idle.png', framesMax: 4 },
        run: { imageSrc: './img/kenji/Run.png', framesMax: 8 },
        jump: { imageSrc: './img/kenji/Jump.png', framesMax: 2 },
        fall: { imageSrc: './img/kenji/Fall.png', framesMax: 2 },
        attack1: { imageSrc: './img/kenji/Attack1.png', framesMax: 4 },
        takeHit: { imageSrc: './img/kenji/TakeHit.png', framesMax: 3 },
        defend: { imageSrc: './img/kenji/TakeHit.png', framesMax: 3 },
        death: { imageSrc: './img/kenji/Death.png', framesMax: 7 }
    },
    attackBox: {
        offset: { x: 60, y: 50 },
        width: 140,
        height: 50
    }
});

console.log(player);

const keys = {
    moveLeft: { pressed: false },
    moveRight: { pressed: false },
    jump: { pressed: false }
};

// --- Funções Auxiliares ---

function showHitFeedback(x, y, value, type) {
    // Spawn particles
    if (gameSettings.graphics.particles) {
        const particleCount = type === 'blocked' ? 5 : 10;
        const color = type === 'blocked' ? '#00bfff' : '#ff0000'; // Blue for block, Red for blood
        for (let i = 0; i < particleCount; i++) {
            particles.push(new Particle({
                position: { x: x, y: y },
                velocity: { x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6 },
                radius: Math.random() * 3,
                color: color
            }));
        }
    }

    const container = document.getElementById('hit-feedback-container');
    const el = document.createElement('div');
    el.classList.add('hit-popup');
    if (type) el.classList.add(type);
    
    // Posição ajustada para a tela (canvas coords -> screen coords)
    // Como o canvas ocupa 100% da tela, as coordenadas são diretas, 
    // mas precisamos considerar que o CSS 'top/left' usa coordenadas de página.
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    
    if (type === 'blocked') {
        el.innerHTML = `<i class="fas fa-shield-alt"></i> ${value}`;
    } else {
        el.innerHTML = `-${value}`;
    }

    container.appendChild(el);

    // Remove do DOM após animação
    setTimeout(() => {
        el.remove();
    }, 800);
}

function rectangularCollision({ rectangle1, rectangle2 }) {
    return (
        rectangle1.attackBox.position.x + rectangle1.attackBox.width >= rectangle2.position.x &&
        rectangle1.attackBox.position.x <= rectangle2.position.x + rectangle2.width &&
        rectangle1.attackBox.position.y + rectangle1.attackBox.height >= rectangle2.position.y &&
        rectangle1.attackBox.position.y <= rectangle2.position.y + rectangle2.height
    );
}

function determineWinner({ player, enemy, timerId }) {
    clearTimeout(timerId);
    gameOver = true;
    
    let resultText = '';
    if (player.health === enemy.health) {
        resultText = 'Empate';
    } else if (player.health > enemy.health) {
        resultText = 'Jogador 1 Venceu';
    } else if (player.health < enemy.health) {
        resultText = 'Inimigo Venceu';
    }
    
    document.querySelector('#displayText').style.display = 'flex';
    document.querySelector('#displayText').innerHTML = resultText;
    
    // Show Game Over Modal after a short delay
    setTimeout(() => {
        showGameOverModal(resultText);
    }, 1500);
}

function showGameOverModal(title) {
    const modal = document.getElementById('game-over-modal');
    const titleEl = document.getElementById('game-over-title');
    
    if (titleEl) titleEl.innerText = title;
    
    if (modal) {
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
        
        // Auto-focus restart button
        setTimeout(() => {
            const btn = document.getElementById('game-over-restart');
            if(btn) btn.focus();
        }, 50);
    }
}

// --- Timer ---
let timer = 60;
let timerId;
function decreaseTimer() {
    if (gamePaused) {
        timerId = setTimeout(decreaseTimer, 100);
        return;
    }

    if (timer > 0 && !gameOver) {
        timerId = setTimeout(decreaseTimer, 1000);
        timer--;
        document.querySelector('#timer').innerHTML = timer;
    }

    if (timer === 0) {
        determineWinner({ player, enemy, timerId });
    }
}
// decreaseTimer(); // Iniciado após contagem regressiva

// --- Loop Principal ---

function animate() {
    window.requestAnimationFrame(animate);
    
    if (gamePaused) {
        return;
    }
    
    // Limpar tela (não precisa fillRect preto se desenhar background)
    c.fillStyle = 'black';
    c.fillRect(0, 0, canvas.width, canvas.height);
    
    background.update();
    shop.update();
    
    // Overlay branco semi-transparente para contraste (opcional, bom para destacar personagens)
    c.fillStyle = 'rgba(255, 255, 255, 0.15)';
    c.fillRect(0, 0, canvas.width, canvas.height);

    // Particles
    particles.forEach((particle, index) => {
        if (particle.opacity <= 0) {
            particles.splice(index, 1);
        } else {
            particle.update();
        }
    });

    // Update Players
    player.update();
    enemy.update();
    
    // Check for death to end game immediately
    if (gameStarted && !gameOver) {
        if (player.health <= 0 || enemy.health <= 0) {
            determineWinner({ player, enemy, timerId });
        }
    }

    if (!interactionHappened) {
        c.fillStyle = 'white';
        c.font = '20px "Press Start 2P"';
        c.textAlign = 'center';
        c.fillText('Press any key to start', canvas.width / 2, canvas.height / 2);
        return;
    }

    if (!gameStarted) {
        c.fillStyle = 'white';
        c.font = '80px "Press Start 2P"';
        c.textAlign = 'center';
        c.fillText(countdown, canvas.width / 2, canvas.height / 2);
        return;
    }

    // Reset Velocity X
    player.velocity.x = 0;
    enemy.velocity.x = 0;

    // --- Movimentação do Jogador ---
    if (!player.isDefending) {
        if (keys.moveLeft.pressed && player.lastKey === 'moveLeft') {
            player.velocity.x = -3; // Reduzido de 5
            player.switchSprite('run');
            player.facingRight = false;
        } else if (keys.moveRight.pressed && player.lastKey === 'moveRight') {
            player.velocity.x = 3; // Reduzido de 5
            player.switchSprite('run');
            player.facingRight = true;
        } else {
            player.switchSprite('idle');
        }
    }

    if (player.velocity.y < 0) {
        player.switchSprite('jump');
    } else if (player.velocity.y > 0) {
        player.switchSprite('fall');
    }

    // --- IA do Inimigo (Perseguir e Atacar) ---
    // Distância para o player
    const distanceX = player.position.x - enemy.position.x;
    const distanceY = player.position.y - enemy.position.y;
    const attackRange = 100; // Alcance para começar a atacar

    // Parâmetros de Dificuldade
    const difficulty = gameSettings.gameplay.difficulty || 'normal';
    const difficultyParams = {
        easy: {
            reactionDelayMin: 400,
            reactionDelayVar: 600, // 400-1000ms
            attackChance: 0.01,
            defendChance: 0.6
        },
        normal: {
            reactionDelayMin: 100,
            reactionDelayVar: 650, // 100-750ms
            attackChance: 0.02,
            defendChance: 0.95
        },
        hard: {
            reactionDelayMin: 50,
            reactionDelayVar: 350, // 50-400ms
            attackChance: 0.05,
            defendChance: 0.99
        }
    };
    const aiParams = difficultyParams[difficulty];

    if (!enemy.dead) {
        // Resetar flag de reação se o player parou de atacar
        if (!player.isAttacking) {
            enemy.isReacting = false;
        }

        // Lógica de Defesa da IA com "Margem de Erro Humana"
        // Só reage se o player estiver atacando, perto, e se já não estiver reagindo a esse ataque
        if (player.isAttacking && Math.abs(distanceX) < attackRange + 100 && !enemy.isReacting) {
            enemy.isReacting = true; // Marca que já "viu" este ataque
            
            // Simula imperfeição humana no timing (Reaction Delay)
            const humanReactionDelay = Math.random() * aiParams.reactionDelayVar + aiParams.reactionDelayMin; 

            const attemptDefense = () => {
                if (gamePaused) {
                    setTimeout(attemptDefense, 100);
                    return;
                }

                // Verifica se ainda faz sentido defender (player não cancelou ataque, jogo rolando)
                if (player.isAttacking && !enemy.dead && !enemy.isDefending) {
                    // Chance de defender baseada na dificuldade
                    if (Math.random() < aiParams.defendChance) { 
                        enemy.defend();
                    }
                }
            };

            setTimeout(attemptDefense, humanReactionDelay);
        }

        // Perseguição simples
        if (Math.abs(distanceX) > attackRange) {
            if (distanceX > 0) {
                enemy.velocity.x = 2; // Reduzido de 4
                enemy.switchSprite('run');
                enemy.facingRight = true;
            } else {
                enemy.velocity.x = -2; // Reduzido de 4
                enemy.switchSprite('run');
                enemy.facingRight = false;
            }
        } else {
            // Atacar se estiver no alcance
            // Ajustar direção para o player antes de atacar
            if (distanceX > 0) enemy.facingRight = true;
            else enemy.facingRight = false;
            
            enemy.switchSprite('idle');
            // IA simples de ataque
            if (Math.random() < aiParams.attackChance) { // Chance baseada na dificuldade
                enemy.attack();
            }
        }
    }

    // --- Colisão e Hits ---

    // Player Atacando
    if (
        rectangularCollision({ rectangle1: player, rectangle2: enemy }) &&
        player.isAttacking &&
        player.framesCurrent === 4 // Frame de impacto
    ) {
        // Verificar se inimigo está defendendo está dentro do método takeHit
        enemy.takeHit(10 * (player.attackBox.damageMultiplier || 1));
        player.isAttacking = false; // Resetar para não dar hit kill múltiplo no mesmo ataque
        
        // Se foi counter, criar efeito visual extra (opcional)
        if (player.attackBox.damageMultiplier > 1) {
            // Efeito de counter
        }
    }

    // Se player errar ataque
    if (player.isAttacking && player.framesCurrent === 4) {
        player.isAttacking = false;
    }

    // Enemy Atacando
    if (
        rectangularCollision({ rectangle1: enemy, rectangle2: player }) &&
        enemy.isAttacking &&
        enemy.framesCurrent === 2 // Frame de impacto do Kenji
    ) {
        player.takeHit(10);
        enemy.isAttacking = false;
    }

    if (enemy.isAttacking && enemy.framesCurrent === 2) {
        enemy.isAttacking = false;
    }
    
    // Atualizar Interface
    updateInterface();
}

// --- UI Update ---
const playerHealthBar = document.querySelector('#playerHealth');
const enemyHealthBar = document.querySelector('#enemyHealth');
const playerStaminaBar = document.querySelector('#playerStamina');
const attackCooldownCircle = document.querySelector('#attackCooldownBox .progress-ring__circle');
const defenseCooldownCircle = document.querySelector('#defenseCooldownBox .progress-ring__circle');
const defenseIconBox = document.querySelector('#defenseCooldownBox');
const attackIconBox = document.querySelector('#attackCooldownBox');

const circumference = 138; // 2 * PI * 22

function updateInterface() {
    // Health Bars
    const playerHealthPercent = Math.max(0, (player.health / 100) * 100);
    const enemyHealthPercent = Math.max(0, (enemy.health / 100) * 100);
    playerHealthBar.style.width = playerHealthPercent + '%';
    enemyHealthBar.style.width = enemyHealthPercent + '%';

    // Stamina Bar
    const playerStaminaPercent = Math.max(0, (player.stamina / player.maxStamina) * 100);
    playerStaminaBar.style.width = playerStaminaPercent + '%';

    // Attack Cooldown
    const now = Date.now();
    const timeSinceAttack = now - player.lastAttackTime;
    if (timeSinceAttack < player.attackCooldown) {
        const ratio = 1 - (timeSinceAttack / player.attackCooldown);
        const offset = ratio * circumference;
        attackCooldownCircle.style.strokeDashoffset = -offset; // Enche o circulo
        attackIconBox.classList.add('on-cooldown');
    } else {
        attackCooldownCircle.style.strokeDashoffset = 0;
        attackIconBox.classList.remove('on-cooldown');
    }

    // Counter Ready Visual
    if (player.canCounter) {
        attackIconBox.classList.add('counter-ready');
    } else {
        attackIconBox.classList.remove('counter-ready');
    }

    // Defense Cooldown & Active State
    const timeSinceDefense = now - player.lastDefenseTime;
    
    // Cooldown Circle
    if (timeSinceDefense < player.defenseCooldown) {
         const ratio = 1 - (timeSinceDefense / player.defenseCooldown);
         const offset = ratio * circumference;
         defenseCooldownCircle.style.strokeDashoffset = -offset;
         defenseIconBox.classList.add('on-cooldown');
    } else {
         defenseCooldownCircle.style.strokeDashoffset = 0;
         defenseIconBox.classList.remove('on-cooldown');
    }

    // Active Defense Glow
    if (player.isDefending) {
        defenseIconBox.classList.add('active-defense');
        defenseIconBox.classList.remove('on-cooldown'); // Prioriza o visual de ativo
    } else {
        defenseIconBox.classList.remove('active-defense');
    }
}

// --- Event Listeners ---

// Iniciar contagem automaticamente ao carregar
let countdownInterval;
function startCountdown() {
    interactionHappened = true;
    
    // Reset Countdown
    countdown = 3; // Faster restart
    clearInterval(countdownInterval);
    
    // Tentar tocar música (pode falhar sem interação, mas tentamos)
    if (player.audio.backgroundMusic) {
        player.audio.backgroundMusic.currentTime = 0;
        player.audio.backgroundMusic.play().catch(e => console.log("Waiting for interaction to play audio..."));
    }
    
    // Initial Draw
    // animate(); // REMOVED: Loop is always running

    countdownInterval = setInterval(() => {
        countdown--;
        if (countdown <= 0) {
            clearInterval(countdownInterval);
            gameStarted = true;
            decreaseTimer();
        }
    }, 1000);
}

// Inicia imediatamente
// startCountdown(); // REMOVIDO: Agora iniciado pelo menu

window.addEventListener('keydown', (event) => {
    if (remappingAction) {
        event.preventDefault();
        handleRemapInput(event.key);
        return;
    }

    if (event.key === 'Escape') {
        handleEscape();
        return;
    }

    if (pauseMenuOpen) {
        handlePauseMenuNavigation(event);
        return;
    }

    if (gameStarted) {
        if (player.audio.backgroundMusic.paused) player.audio.backgroundMusic.play().catch(e => {});
        // if (player.audio.ambience && player.audio.ambience.paused) player.audio.ambience.play().catch(e => {});
    }

    if (!gameStarted || player.dead || gamePaused) return;

    const key = event.key;

    if (key === gameSettings.controls.moveRight) {
        keys.moveRight.pressed = true;
        player.lastKey = 'moveRight';
    } else if (key === gameSettings.controls.moveLeft) {
        keys.moveLeft.pressed = true;
        player.lastKey = 'moveLeft';
    } else if (key === gameSettings.controls.jump) {
        player.jump();
    } else if (key === gameSettings.controls.attack) {
        player.attack();
    } else if (key === gameSettings.controls.defend) {
        player.defend();
    }
});

window.addEventListener('keyup', (event) => {
    const key = event.key;
    if (key === gameSettings.controls.moveRight) {
        keys.moveRight.pressed = false;
    } else if (key === gameSettings.controls.moveLeft) {
        keys.moveLeft.pressed = false;
    }
});

animate();

// --- MENU & SETTINGS SYSTEM ---

const translations = {
    "pt-BR": {
        "menu.story": "Modo História",
        "menu.adventure": "Modo Aventura",
        "menu.combat": "Modo Combate",
        "menu.settings": "Configurações",
        "menu.exit": "Sair do Jogo",
        "settings.title": "Configurações",
        "settings.tabs.audio": "Áudio",
        "settings.tabs.graphics": "Gráficos",
        "settings.tabs.controls": "Controles",
        "settings.tabs.gameplay": "Jogabilidade",
        "settings.sections.volume": "Volumes",
        "settings.sections.output": "Saída",
        "settings.sections.display": "Exibição",
        "settings.sections.visuals": "Visuais",
        "settings.sections.general": "Geral",
        "settings.audio.master": "Volume Master",
        "settings.audio.music": "Volume Música",
        "settings.audio.sfx": "Volume Efeitos (SFX)",
        "settings.audio.voices": "Volume Vozes",
        "settings.audio.ambience": "Volume Ambiente",
        "settings.audio.ui": "Volume UI",
        "settings.audio.mute_all": "Mute Geral",
        "settings.graphics.resolution": "Resolução Interna",
        "settings.graphics.fullscreen": "Tela Cheia",
        "settings.graphics.particles": "Partículas",
        "settings.graphics.hud": "Mostrar HUD",
        "settings.controls.remap": "Mapeamento",
        "controls.move_left": "Mover Esquerda",
        "controls.move_right": "Mover Direita",
        "controls.jump": "Pular",
        "controls.attack": "Ataque",
        "settings.gameplay.language": "Idioma / Language",
        "settings.gameplay.difficulty": "Dificuldade",
        "settings.unsaved": "Alterações não salvas",
        "settings.confirm_discard_title": "Descartar Alterações?",
        "settings.confirm_discard_msg": "Você tem alterações não salvas. Deseja descartá-las?",
        "settings.reset_confirm_title": "Restaurar Padrões?",
        "settings.reset_confirm_msg": "Deseja restaurar todas as configurações para o padrão?",
        "pause.title": "Jogo Pausado",
        "pause.resume": "Continuar",
        "pause.settings": "Configurações",
        "pause.restart": "Reiniciar Combate",
        "pause.main_menu": "Voltar ao Menu Inicial",
        "pause.hint": "ESC para continuar • Enter para selecionar • Setas para navegar",
        "pause.back_confirm_title": "Sair para o Menu?",
        "pause.back_confirm_msg": "Deseja realmente sair? O progresso deste combate será perdido.",
        "menu.exit_confirm_title": "Sair do Jogo?",
        "menu.exit_confirm_msg": "Deseja fechar a aba do jogo?",
        "common.confirm_title": "Confirmação",
        "common.confirm_msg": "Tem certeza?",
        "dev.title": "Em Desenvolvimento",
        "dev.message": "Esta funcionalidade ainda está sendo forjada pelos nossos ferreiros.",
        "common.back": "Voltar",
        "common.save": "Salvar",
        "common.ok": "Entendido",
        "common.yes": "Sim",
        "common.no": "Não",
        "common.cancel": "Cancelar",
        "common.confirm": "Confirmar",
        "settings.reset_btn": "Restaurar",
        "settings.discard_btn": "Descartar",
        "menu.exit_btn": "Sair"
    },
    "en": {
        "menu.story": "Story Mode",
        "menu.adventure": "Adventure Mode",
        "menu.combat": "Combat Mode",
        "menu.settings": "Settings",
        "menu.exit": "Exit Game",
        "settings.title": "Settings",
        "settings.tabs.audio": "Audio",
        "settings.tabs.graphics": "Graphics",
        "settings.tabs.controls": "Controls",
        "settings.tabs.gameplay": "Gameplay",
        "settings.sections.volume": "Volumes",
        "settings.sections.output": "Output",
        "settings.sections.display": "Display",
        "settings.sections.visuals": "Visuals",
        "settings.sections.general": "General",
        "settings.audio.master": "Master Volume",
        "settings.audio.music": "Music Volume",
        "settings.audio.sfx": "SFX Volume",
        "settings.audio.voices": "Voice Volume",
        "settings.audio.ambience": "Ambience Volume",
        "settings.audio.ui": "UI Volume",
        "settings.audio.mute_all": "Mute All",
        "settings.graphics.resolution": "Internal Resolution",
        "settings.graphics.fullscreen": "Fullscreen",
        "settings.graphics.particles": "Particles",
        "settings.graphics.hud": "Show HUD",
        "settings.controls.remap": "Key Mapping",
        "controls.move_left": "Move Left",
        "controls.move_right": "Move Right",
        "controls.jump": "Jump",
        "controls.attack": "Attack",
        "settings.gameplay.language": "Language / Idioma",
        "settings.gameplay.difficulty": "Difficulty",
        "settings.unsaved": "Unsaved Changes",
        "settings.confirm_discard_title": "Discard Changes?",
        "settings.confirm_discard_msg": "You have unsaved changes. Do you want to discard them?",
        "settings.reset_confirm_title": "Reset Defaults?",
        "settings.reset_confirm_msg": "Do you want to reset all settings to default?",
        "pause.title": "Game Paused",
        "pause.resume": "Resume",
        "pause.settings": "Settings",
        "pause.restart": "Restart Fight",
        "pause.main_menu": "Back to Main Menu",
        "pause.hint": "ESC to resume • Enter to select • Arrows to navigate",
        "pause.back_confirm_title": "Leave Fight?",
        "pause.back_confirm_msg": "Do you really want to leave? Progress in this fight will be lost.",
        "menu.exit_confirm_title": "Exit Game?",
        "menu.exit_confirm_msg": "Do you want to close the game tab?",
        "common.confirm_title": "Confirmation",
        "common.confirm_msg": "Are you sure?",
        "dev.title": "Under Development",
        "dev.message": "This feature is still being forged by our smiths.",
        "common.back": "Back",
        "common.save": "Save",
        "common.ok": "Understood",
        "common.yes": "Yes",
        "common.no": "No",
        "common.cancel": "Cancel",
        "common.confirm": "Confirm",
        "settings.reset_btn": "Reset",
        "settings.discard_btn": "Discard",
        "menu.exit_btn": "Exit"
    }
};

// Default Settings
const defaultSettings = {
    audio: {
        master: 100,
        music: 80,
        sfx: 100,
        voices: 100,
        ambience: 100,
        ui: 100,
        muted: false
    },
    graphics: {
        resolution: "1.0",
        fullscreen: false,
        particles: true,
        hud: true
    },
    controls: {
        moveLeft: 'a',
        moveRight: 'd',
        jump: 'w',
        attack: ' ',
        defend: 's'
    },
    gameplay: {
        language: "pt-BR",
        difficulty: "normal",
        pauseFocus: true
    }
};

// State
let gameSettings = JSON.parse(JSON.stringify(defaultSettings));
let originalSettings = JSON.parse(JSON.stringify(defaultSettings));
let lastPreviewTime = 0;
let remappingAction = null; // Track which action is being remapped
let currentConfirmCallback = null;

// Elements
const mainMenu = document.getElementById('main-menu-overlay');
const settingsModal = document.getElementById('settings-modal');
const devModal = document.getElementById('dev-modal');
const confirmModal = document.getElementById('confirm-modal');
const pauseModal = document.getElementById('pause-modal');
const unsavedIndicator = document.getElementById('unsaved-indicator');
const saveBtn = document.getElementById('save-settings');

// --- Initialization ---

function init() {
    // Attach Menu Event Listeners
    document.querySelectorAll('.menu-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const action = btn.getAttribute('data-action');
            handleMenuAction(action);
        });
    });

    // Settings Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            // UI Sound
            playSound('ui');
            
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
            
            btn.classList.add('active');
            const tabId = btn.getAttribute('data-tab');
            document.getElementById(`tab-${tabId}`).classList.add('active');
        });
    });

    // Settings Actions
    document.getElementById('close-settings').addEventListener('click', () => handleCloseSettings());
    document.getElementById('save-settings').addEventListener('click', () => {
        saveSettings();
        handleCloseSettings(true); // Force close
    });
    document.getElementById('reset-settings').addEventListener('click', resetSettings);
    
    // Dev Modal
    document.getElementById('close-dev').addEventListener('click', closeDevModal);

    // Confirm Modal
    document.getElementById('confirm-yes').addEventListener('click', () => {
        if (currentConfirmCallback) {
            currentConfirmCallback();
        }
        closeConfirmModal();
    });
    document.getElementById('confirm-no').addEventListener('click', closeConfirmModal);

    const pauseResumeBtn = document.getElementById('pause-resume');
    const pauseSettingsBtn = document.getElementById('pause-settings');
    const pauseRestartBtn = document.getElementById('pause-restart');
    const pauseMainMenuBtn = document.getElementById('pause-mainmenu');

    if (pauseResumeBtn) pauseResumeBtn.addEventListener('click', resumeFromPause);
    if (pauseSettingsBtn) pauseSettingsBtn.addEventListener('click', openSettingsFromPause);
    if (pauseRestartBtn) pauseRestartBtn.addEventListener('click', restartCombatFromPause);
    if (pauseMainMenuBtn) pauseMainMenuBtn.addEventListener('click', confirmBackToMainMenu);

    // Init Inputs
    initAudioControls();
    initGraphicsControls();
    initGameplayControls();
    initControls();

    // Initial Language
    updateLanguage(gameSettings.gameplay.language);
}

// --- Menu Logic ---

function handleMenuAction(action) {
    playSound('ui');
    switch(action) {
        case 'combat':
            startGame();
            break;
        case 'settings':
            openSettings();
            break;
        case 'story':
        case 'adventure':
            openDevModal();
            break;
        case 'exit':
            showConfirmModal('menu.exit_confirm_title', 'menu.exit_confirm_msg', () => {
                window.close();
            }, 'menu.exit_btn', 'common.cancel');
            break;
    }
}

function startGame() {
    mainMenu.style.display = 'none';
    startCountdown();
}

function openSettings() {
    originalSettings = JSON.parse(JSON.stringify(gameSettings));
    
    updateUIFromSettings();
    
    checkUnsavedChanges();

    settingsOrigin = 'menu';
    settingsModal.classList.remove('hidden');
    settingsModal.style.display = 'flex';
}

function handleCloseSettings(force = false) {
    if (!force && hasUnsavedChanges()) {
        showConfirmModal('settings.confirm_discard_title', 'settings.confirm_discard_msg', () => {
            discardSettings();
            closeSettings(true);
        }, 'settings.discard_btn', 'common.cancel');
    } else {
        closeSettings();
    }
}

function closeSettings(force = false) {
    settingsModal.classList.add('hidden');
    setTimeout(() => {
        settingsModal.style.display = 'none';
    }, 300);
    
    if (force) {
    }

    if (settingsOrigin === 'pause') {
        settingsOrigin = null;
        if (pauseModal && pauseMenuOpen) {
            pauseModal.classList.remove('hidden');
            pauseModal.style.display = 'flex';
        }
    } else {
        settingsOrigin = null;
    }
}

function saveSettings() {
    // Commit changes
    originalSettings = JSON.parse(JSON.stringify(gameSettings));
    
    // Apply Gameplay/Graphics changes that need trigger
    applyImmediateSettings();
    
    checkUnsavedChanges();
    playSound('ui');
}

function discardSettings() {
    // Revert to original
    gameSettings = JSON.parse(JSON.stringify(originalSettings));
    updateUIFromSettings();
    checkUnsavedChanges();
}

function resetSettings() {
    showConfirmModal('settings.reset_confirm_title', 'settings.reset_confirm_msg', () => {
        gameSettings = JSON.parse(JSON.stringify(defaultSettings));
        updateUIFromSettings();
        checkUnsavedChanges();
        playSound('ui');
    }, 'settings.reset_btn', 'common.cancel');
}

function hasUnsavedChanges() {
    return JSON.stringify(gameSettings) !== JSON.stringify(originalSettings);
}

function checkUnsavedChanges() {
    const hasChanges = hasUnsavedChanges();
    
    if (hasChanges) {
        unsavedIndicator.style.opacity = '1';
        saveBtn.removeAttribute('disabled');
    } else {
        unsavedIndicator.style.opacity = '0';
        saveBtn.setAttribute('disabled', 'true');
    }
}

function updateUIFromSettings() {
    // Audio
    for (const [key, value] of Object.entries(gameSettings.audio)) {
        if (key === 'muted') {
            document.getElementById('mute-all').checked = value;
            toggleAudioControls(!value);
        } else {
            const slider = document.querySelector(`.audio-group[data-type="${key}"] .slider`);
            const display = document.querySelector(`.audio-group[data-type="${key}"] .volume-percent`);
            if (slider) slider.value = value;
            if (display) display.textContent = value + '%';
        }
    }

    // Graphics
    document.getElementById('graphics-resolution').value = gameSettings.graphics.resolution;
    document.getElementById('graphics-fullscreen').checked = gameSettings.graphics.fullscreen;
    document.getElementById('graphics-particles').checked = gameSettings.graphics.particles;
    document.getElementById('graphics-hud').checked = gameSettings.graphics.hud;

    // Gameplay
    document.getElementById('gameplay-language').value = gameSettings.gameplay.language;
    document.getElementById('gameplay-difficulty').value = gameSettings.gameplay.difficulty;
    document.getElementById('gameplay-pause-focus').checked = gameSettings.gameplay.pauseFocus;
    
    // Controls
    updateControlsUI();
    
    // Apply realtime updates (like volume)
    updateAudioEngine();
}

// Window Focus / Blur
window.addEventListener('blur', () => {
    if (gameSettings.gameplay.pauseFocus && gameStarted && !player.dead && !pauseMenuOpen) {
        openPauseMenu();
    }
});

window.addEventListener('focus', () => {
    if (gameSettings.gameplay.pauseFocus && gamePaused && gameStarted && !player.dead && pauseMenuOpen) {
        const pauseResumeBtn = document.getElementById('pause-resume');
        if (pauseResumeBtn) pauseResumeBtn.focus();
    }
});

function applyImmediateSettings() {
    // Apply Language
    updateLanguage(gameSettings.gameplay.language);
    
    // Apply Fullscreen
    if (gameSettings.graphics.fullscreen) {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(e => {});
        }
    } else {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(e => {});
        }
    }

    // Apply HUD
    const uiLayer = document.querySelector('.ui-layer');
    if (uiLayer) {
        uiLayer.style.display = gameSettings.graphics.hud ? 'block' : 'none';
    }
    
    // Apply Resolution (Simple Scale)
    // Note: In a real engine, we'd change canvas buffer size. 
    // Here we might just restart context or simple ignored for this demo
}

// --- Modals ---

function openDevModal() {
    devModal.classList.remove('hidden');
    devModal.style.display = 'flex';
}

function closeDevModal() {
    devModal.classList.add('hidden');
    setTimeout(() => {
        devModal.style.display = 'none';
    }, 300);
}

function showConfirmModal(titleKey, msgKey, onConfirm, confirmBtnKey = 'common.yes', cancelBtnKey = 'common.no') {
    currentConfirmCallback = onConfirm;
    
    // Update text content
    const titleEl = document.getElementById('confirm-title');
    const msgEl = document.getElementById('confirm-message');
    const confirmBtn = document.getElementById('confirm-yes');
    const cancelBtn = document.getElementById('confirm-no');
    
    if (titleEl) titleEl.setAttribute('data-i18n', titleKey);
    if (msgEl) msgEl.setAttribute('data-i18n', msgKey);
    if (confirmBtn) confirmBtn.setAttribute('data-i18n', confirmBtnKey);
    if (cancelBtn) cancelBtn.setAttribute('data-i18n', cancelBtnKey);
    
    updateLanguage(gameSettings.gameplay.language);

    confirmModal.classList.remove('hidden');
    confirmModal.style.display = 'flex';
}

function closeConfirmModal() {
    confirmModal.classList.add('hidden');
    setTimeout(() => {
        confirmModal.style.display = 'none';
    }, 300);
}

function openPauseMenu() {
    if (!gameStarted || player.dead || pauseMenuOpen) return;
    
    console.log("Iniciando Pause..."); // Debug

    gamePaused = true;
    pauseMenuOpen = true;
    
    // Visual Feedback on UI Layer
    const uiLayer = document.querySelector('.ui-layer');
    if (uiLayer) uiLayer.classList.add('paused');

    // Garantir que pegamos o modal, mesmo que a referência global tenha falhado
    const modal = document.getElementById('pause-modal');
    if (modal) {
        console.log("Mostrando Modal de Pause"); // Debug
        modal.classList.remove('hidden');
        modal.style.display = 'flex';
        modal.style.opacity = '1';
        // z-index removido para não cobrir o modal de confirmação (que tem z-index definido no CSS)
    } else {
        console.error("ERRO: Elemento #pause-modal não encontrado!");
    }

    if (!pauseAudioState) {
        pauseAudioState = {
            music: player.audio.backgroundMusic.volume,
            ambience: player.audio.ambience ? player.audio.ambience.volume : null
        };
        player.audio.backgroundMusic.volume = pauseAudioState.music * 0.3;
        if (player.audio.ambience && pauseAudioState.ambience != null) {
            player.audio.ambience.volume = pauseAudioState.ambience * 0.3;
        }
    }
    
    // Focar no botão com um pequeno delay para garantir renderização
    setTimeout(() => {
        const pauseResumeBtn = document.getElementById('pause-resume');
        if (pauseResumeBtn) pauseResumeBtn.focus();
    }, 10);
}

function resumeFromPause() {
    if (!pauseMenuOpen) return;
    pauseMenuOpen = false;
    gamePaused = false;
    
    // Remove Visual Feedback on UI Layer
    const uiLayer = document.querySelector('.ui-layer');
    if (uiLayer) uiLayer.classList.remove('paused');

    if (pauseModal) {
        pauseModal.classList.add('hidden');
        setTimeout(() => {
            pauseModal.style.display = 'none';
        }, 300);
    }
    if (pauseAudioState) {
        player.audio.backgroundMusic.volume = pauseAudioState.music;
        if (player.audio.ambience && pauseAudioState.ambience != null) {
            player.audio.ambience.volume = pauseAudioState.ambience;
        }
        pauseAudioState = null;
    }
}

function openSettingsFromPause() {
    if (!pauseMenuOpen) return;
    settingsOrigin = 'pause';
    if (pauseModal) {
        pauseModal.classList.add('hidden');
        pauseModal.style.display = 'none';
    }
    originalSettings = JSON.parse(JSON.stringify(gameSettings));
    updateUIFromSettings();
    checkUnsavedChanges();
    settingsModal.classList.remove('hidden');
    settingsModal.style.display = 'flex';
}

function resetMatch() {
    // 1. Reset Game State
    gameStarted = false; // Wait for countdown
    gamePaused = false;
    pauseMenuOpen = false;
    gameOver = false; // Ensure this matches global state if exists (not explicitly defined but implied by determineWinner logic)
    
    // 2. Hide UI Overlays & Reset Visuals
    document.querySelector('#displayText').style.display = 'none';
    if (pauseModal) {
        pauseModal.classList.add('hidden');
        pauseModal.style.display = 'none';
    }
    const uiLayer = document.querySelector('.ui-layer');
    if (uiLayer) uiLayer.classList.remove('paused');
    
    // 3. Reset Entities
    player.dead = false;
    player.image = player.sprites.idle.image; // Force image reset
    player.framesMax = player.sprites.idle.framesMax;
    player.framesCurrent = 0;
    player.health = 100;
    player.position.x = 100;
    player.position.y = 0;
    player.velocity.x = 0;
    player.velocity.y = 0;
    player.switchSprite('idle');
    
    enemy.dead = false;
    enemy.image = enemy.sprites.idle.image; // Force image reset
    enemy.framesMax = enemy.sprites.idle.framesMax;
    enemy.framesCurrent = 0;
    enemy.health = 100;
    enemy.position.x = canvas.width - 200;
    enemy.position.y = 100;
    enemy.velocity.x = 0;
    enemy.velocity.y = 0;
    enemy.switchSprite('idle');

    // Reset Health Bars
    document.querySelector('#playerHealth').style.width = '100%';
    document.querySelector('#enemyHealth').style.width = '100%';

    // 4. Reset Timer
    clearTimeout(timerId);
    clearInterval(countdownInterval); // Ensure no pending countdowns
    timer = 60;
    document.querySelector('#timer').innerHTML = timer;
    
    // 5. Restore Audio Volume if paused
    if (pauseAudioState) {
        if (player.audio.backgroundMusic) player.audio.backgroundMusic.volume = pauseAudioState.music;
        if (player.audio.ambience && pauseAudioState.ambience != null) {
            player.audio.ambience.volume = pauseAudioState.ambience;
        }
        pauseAudioState = null;
    }

    // 6. Start Countdown
    startCountdown();
}

function returnToMainMenu() {
    console.log("Executando returnToMainMenu...");
    try {
        // 1. Reset Game State
        gameStarted = false;
        gamePaused = false;
        pauseMenuOpen = false;
        gameOver = false;
        
        // 2. Hide UI Overlays
        const displayText = document.querySelector('#displayText');
        if (displayText) displayText.style.display = 'none';

        const pauseModal = document.getElementById('pause-modal');
        if (pauseModal) {
            pauseModal.classList.add('hidden');
            pauseModal.style.display = 'none';
            pauseModal.style.opacity = '0';
        }

        const uiLayer = document.querySelector('.ui-layer');
        if (uiLayer) uiLayer.classList.remove('paused');

        // 3. Reset Timer
        clearTimeout(timerId);
        clearInterval(countdownInterval);
        timer = 60;
        const timerEl = document.querySelector('#timer');
        if (timerEl) timerEl.innerHTML = timer;
        
        // 4. Reset Entities (Cleaner visual state)
        if (typeof player !== 'undefined') {
            player.dead = false;
            player.image = player.sprites.idle.image;
            player.framesMax = player.sprites.idle.framesMax;
            player.framesCurrent = 0;
            player.health = 100;
            player.position.x = 100;
            player.switchSprite('idle');
        }
        
        if (typeof enemy !== 'undefined') {
            enemy.dead = false;
            enemy.image = enemy.sprites.idle.image;
            enemy.framesMax = enemy.sprites.idle.framesMax;
            enemy.framesCurrent = 0;
            enemy.health = 100;
            enemy.position.x = canvas.width - 200;
            enemy.switchSprite('idle');
        }

        // Reset Health Bars
        const pHealth = document.querySelector('#playerHealth');
        const eHealth = document.querySelector('#enemyHealth');
        if (pHealth) pHealth.style.width = '100%';
        if (eHealth) eHealth.style.width = '100%';
        
        // 5. Show Main Menu
        const mainMenu = document.getElementById('main-menu-overlay');
        if (mainMenu) {
            console.log("Mostrando Menu Principal");
            mainMenu.classList.remove('hidden');
            mainMenu.style.display = 'flex';
            mainMenu.style.opacity = '1';
        } else {
            console.error("ERRO: Menu Principal não encontrado!");
        }
        
        // 6. Restore Audio
        if (pauseAudioState) {
            if (player.audio.backgroundMusic) player.audio.backgroundMusic.volume = pauseAudioState.music;
            pauseAudioState = null;
        }
    } catch (e) {
        console.error("Erro fatal em returnToMainMenu:", e);
    }
}

function restartCombatFromPause() {
    if (!pauseMenuOpen) return;
    resetMatch();
}

function confirmBackToMainMenu() {
    if (!pauseMenuOpen) return;
    showConfirmModal('pause.back_confirm_title', 'pause.back_confirm_msg', () => {
        returnToMainMenu();
    }, 'menu.exit_btn', 'common.cancel');
}

function handleEscape() {
    if (confirmModal && !confirmModal.classList.contains('hidden')) {
        closeConfirmModal();
        return;
    }
    if (settingsModal && !settingsModal.classList.contains('hidden')) {
        handleCloseSettings();
        return;
    }
    if (pauseMenuOpen) {
        resumeFromPause();
        return;
    }
    if (gameStarted && !player.dead) {
        openPauseMenu();
    }
}

function handlePauseMenuNavigation(event) {
    const buttons = Array.from(document.querySelectorAll('.pause-btn'));
    if (!buttons.length) return;
    const currentIndex = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
        event.preventDefault();
        const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % buttons.length;
        buttons[nextIndex].focus();
    } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        const prevIndex = currentIndex === -1 ? 0 : (currentIndex - 1 + buttons.length) % buttons.length;
        buttons[prevIndex].focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
        if (document.activeElement && buttons.includes(document.activeElement)) {
            event.preventDefault();
            document.activeElement.click();
        }
    }
}

// --- Controls Setup ---

function initAudioControls() {
    document.querySelectorAll('.audio-group').forEach(group => {
        const type = group.getAttribute('data-type');
        const slider = group.querySelector('.slider');
        const minusBtn = group.querySelector('.minus');
        const plusBtn = group.querySelector('.plus');
        const valDisplay = group.querySelector('.volume-percent');

        const updateValue = (val, isPreview = false) => {
            if (gameSettings.audio.muted) return; // Block changes if muted

            let newVal = Math.max(0, Math.min(100, val));
            slider.value = newVal;
            if(valDisplay) valDisplay.textContent = newVal + '%';
            
            gameSettings.audio[type] = newVal;
            updateAudioEngine(isPreview ? type : null);
            checkUnsavedChanges();
        };

        // Input
        slider.addEventListener('input', (e) => updateValue(parseInt(e.target.value), true));

        // Stepper Logic
        let interval;
        const startChange = (delta) => {
            if (gameSettings.audio.muted) return;
            const step = () => {
                let current = parseInt(slider.value);
                updateValue(current + delta, true);
            };
            step();
            interval = setInterval(step, 100);
        };
        const stopChange = () => clearInterval(interval);

        if (minusBtn) {
            minusBtn.addEventListener('mousedown', () => startChange(-1));
            minusBtn.addEventListener('mouseup', stopChange);
            minusBtn.addEventListener('mouseleave', stopChange);
        }
        if (plusBtn) {
            plusBtn.addEventListener('mousedown', () => startChange(1));
            plusBtn.addEventListener('mouseup', stopChange);
            plusBtn.addEventListener('mouseleave', stopChange);
        }

        // Keyboard
        slider.addEventListener('keydown', (e) => {
            if (gameSettings.audio.muted) return;
            if(e.key.startsWith('Arrow')) {
                let step = (e.shiftKey || e.ctrlKey) ? 5 : 1;
                let current = parseInt(slider.value);
                if(e.key === 'ArrowLeft') updateValue(current - step, true);
                if(e.key === 'ArrowRight') updateValue(current + step, true);
            }
        });
    });

    // Mute All
    const muteCheckbox = document.getElementById('mute-all');
    if (muteCheckbox) {
        muteCheckbox.addEventListener('change', (e) => {
            gameSettings.audio.muted = e.target.checked;
            toggleAudioControls(!e.target.checked);
            updateAudioEngine();
            checkUnsavedChanges();
            playSound('ui');
        });
    }
}

function toggleAudioControls(enabled) {
    const controls = document.querySelectorAll('.audio-group');
    controls.forEach(group => {
        if (enabled) {
            group.classList.remove('disabled');
            group.querySelector('.slider').disabled = false;
        } else {
            group.classList.add('disabled');
            group.querySelector('.slider').disabled = true;
        }
    });
}

function initGraphicsControls() {
    // Resolution
    document.getElementById('graphics-resolution').addEventListener('change', (e) => {
        gameSettings.graphics.resolution = e.target.value;
        checkUnsavedChanges();
        playSound('ui');
    });

    // Fullscreen
    document.getElementById('graphics-fullscreen').addEventListener('change', (e) => {
        gameSettings.graphics.fullscreen = e.target.checked;
        checkUnsavedChanges();
        playSound('ui');
    });

    // Particles
    document.getElementById('graphics-particles').addEventListener('change', (e) => {
        gameSettings.graphics.particles = e.target.checked;
        checkUnsavedChanges();
        playSound('ui');
    });

    // HUD
    document.getElementById('graphics-hud').addEventListener('change', (e) => {
        gameSettings.graphics.hud = e.target.checked;
        checkUnsavedChanges();
        playSound('ui');
    });
}

function restartCombatFromGameOver() {
    const modal = document.getElementById('game-over-modal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
    }
    resetMatch();
}

function returnToMainMenuFromGameOver() {
    const modal = document.getElementById('game-over-modal');
    if (modal) {
        modal.classList.add('hidden');
        modal.style.display = 'none';
    }
    returnToMainMenu();
}

function initControls() {
    updateControlsUI();

    document.querySelectorAll('.key-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (remappingAction) return; // Already remapping

            const action = btn.getAttribute('data-action');
            remappingAction = action;
            
            btn.classList.add('remapping');
            btn.textContent = '...';
            btn.blur(); // Remove focus so Space doesn't trigger click again
            playSound('ui');
        });
    });

    // Game Over Buttons
    const gameOverRestartBtn = document.getElementById('game-over-restart');
    const gameOverMainMenuBtn = document.getElementById('game-over-mainmenu');
    
    if (gameOverRestartBtn) gameOverRestartBtn.addEventListener('click', restartCombatFromGameOver);
    if (gameOverMainMenuBtn) gameOverMainMenuBtn.addEventListener('click', returnToMainMenuFromGameOver);
}

function updateControlsUI() {
    document.querySelectorAll('.key-btn').forEach(btn => {
        const action = btn.getAttribute('data-action');
        if (gameSettings.controls[action]) {
            let keyDisplay = gameSettings.controls[action];
            if (keyDisplay === ' ') keyDisplay = 'SPACE';
            btn.textContent = keyDisplay.toUpperCase();
        }
        btn.classList.remove('remapping');
    });
}

function handleRemapInput(key) {
    if (!remappingAction) return;

    // Allow Escape to cancel
    if (key === 'Escape') {
        remappingAction = null;
        updateControlsUI();
        return;
    }

    // Assign new key
    gameSettings.controls[remappingAction] = key;
    
    // Finish
    remappingAction = null;
    updateControlsUI();
    checkUnsavedChanges();
    playSound('ui');
}

function initGameplayControls() {
    // Language
    document.getElementById('gameplay-language').addEventListener('change', (e) => {
        gameSettings.gameplay.language = e.target.value;
        // Immediate preview of language change (optional, but good UX)
        updateLanguage(e.target.value); 
        checkUnsavedChanges();
        playSound('ui');
    });

    // Difficulty
    document.getElementById('gameplay-difficulty').addEventListener('change', (e) => {
        gameSettings.gameplay.difficulty = e.target.value;
        checkUnsavedChanges();
        playSound('ui');
    });

    // Pause on Focus Loss
    document.getElementById('gameplay-pause-focus').addEventListener('change', (e) => {
        gameSettings.gameplay.pauseFocus = e.target.checked;
        checkUnsavedChanges();
        playSound('ui');
    });
}

// --- Audio Engine Update ---

function updateAudioEngine(previewType = null) {
    if (!player || !player.audio) return;

    const master = gameSettings.audio.muted ? 0 : gameSettings.audio.master / 100;
    
    // Music
    const musicVol = (gameSettings.audio.music / 100) * master;
    if (player.audio.backgroundMusic) player.audio.backgroundMusic.volume = musicVol;

    // Ambience
    // const ambienceVol = (gameSettings.audio.ambience / 100) * master;
    // if (player.audio.ambience) {
    //     player.audio.ambience.volume = ambienceVol;
    //     if (gameStarted && player.audio.ambience.paused && ambienceVol > 0) {
    //         player.audio.ambience.play().catch(()=>{});
    //     }
    // }

    // SFX
    const sfxVol = (gameSettings.audio.sfx / 100) * master;
    if (player.audio.jump) player.audio.jump.volume = sfxVol;
    if (player.audio.attack) player.audio.attack.volume = sfxVol; 
    if (player.audio.hit) player.audio.hit.volume = sfxVol;
    if (player.audio.run) player.audio.run.volume = sfxVol * 0.5;

    // Preview
    if (previewType) {
        playSound(previewType, master);
    }
}

function playSound(type, masterOverride = null) {
    const master = masterOverride !== null ? masterOverride : (gameSettings.audio.muted ? 0 : gameSettings.audio.master / 100);
    if (master <= 0 && type !== 'ui') return; // UI sounds might want to bypass? No, respect master.

    const now = Date.now();
    if (now - lastPreviewTime > 100) { 
        let vol = master;
        
        if (type === 'sfx') vol *= (gameSettings.audio.sfx / 100);
        if (type === 'ui') vol *= (gameSettings.audio.ui / 100);
        if (type === 'voices') vol *= (gameSettings.audio.voices / 100);
        if (type === 'ambience') vol *= (gameSettings.audio.ambience / 100);
        
        // Use hit sound as UI beep for now
        if (player.audio.hit) {
            const beep = player.audio.hit.cloneNode(); 
            beep.volume = Math.max(0, Math.min(1, vol)); 
            beep.play().catch(()=>{});
        }
        lastPreviewTime = now;
    }
}

// --- Language ---

function updateLanguage(lang) {
    document.querySelectorAll('[data-i18n]').forEach(element => {
        const key = element.getAttribute('data-i18n');
        if (translations[lang][key]) {
            element.textContent = translations[lang][key];
        }
    });
}

// Run Init
init();
