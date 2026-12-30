// Carregado com `node -r` só no teste ponta a ponta: faz o processo acreditar
// que agora é RELOGIO_FIXO, para as datas esperadas pelo roteiro (que é escrito
// para 30/12/2026) valerem em qualquer dia. O relógio continua andando a partir
// dali, então timers e expiração de token funcionam normalmente.
const alvo = process.env.RELOGIO_FIXO;
if (alvo) {
  const Original = Date;
  const delta = new Original(alvo).getTime() - Original.now();
  class Relogio extends Original {
    constructor(...args) {
      if (args.length === 0) super(Original.now() + delta);
      else super(...args);
    }
    static now() {
      return Original.now() + delta;
    }
  }
  globalThis.Date = Relogio;
}
