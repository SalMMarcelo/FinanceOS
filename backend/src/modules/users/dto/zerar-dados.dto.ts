import { IsIn } from 'class-validator';

// Exige a palavra digitada: apagar tudo não pode sair de um clique perdido.
export class ZerarDadosDto {
  @IsIn(['ZERAR'], { message: 'Para confirmar, envie confirmacao: "ZERAR"' })
  confirmacao: 'ZERAR';
}
