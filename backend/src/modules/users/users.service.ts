import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityTarget, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { InvestmentTransaction } from '../investments/entities/investment-transaction.entity';
import { Asset } from '../investments/entities/asset.entity';
import { Transaction } from '../transactions/entities/transaction.entity';
import { CardInvoice } from '../card-invoices/entities/card-invoice.entity';
import { InstallmentPurchase } from '../installments/entities/installment-purchase.entity';
import { RecurringRule } from '../recurring/entities/recurring-rule.entity';
import { Budget } from '../budgets/entities/budget.entity';
import { Goal } from '../goals/entities/goal.entity';
import { Alert } from '../dashboard/entities/alert.entity';
import { Card } from '../accounts/entities/card.entity';
import { Account } from '../accounts/entities/account.entity';
import { Category } from '../categories/entities/category.entity';

/**
 * Ordem de exclusão ao zerar: filhos antes dos pais, para nenhuma FK barrar.
 * Cotações somem com os ativos, progresso de meta com as metas (CASCADE).
 * O log de auditoria fica: é registro de segurança, não dado financeiro.
 */
const DADOS_DO_USUARIO: Array<[string, EntityTarget<{ userId?: string | null }>]> = [
  ['movimentos de investimento', InvestmentTransaction],
  ['ativos', Asset],
  ['transações', Transaction],
  ['faturas', CardInvoice],
  ['parcelamentos', InstallmentPurchase],
  ['recorrentes', RecurringRule],
  ['orçamentos', Budget],
  ['metas', Goal],
  ['alertas', Alert],
  ['cartões', Card],
  ['contas', Account],
  ['categorias próprias', Category],
];

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private usersRepository: Repository<User>,
    private dataSource: DataSource,
  ) {}

  /**
   * Apaga todos os dados financeiros do usuário, numa transação só, e mantém
   * o login. Categorias globais ficam; as criadas por ele, não.
   */
  async zerarDados(userId: string): Promise<Record<string, number>> {
    return this.dataSource.transaction(async (manager) => {
      const apagados: Record<string, number> = {};
      for (const [nome, entidade] of DADOS_DO_USUARIO) {
        const r = await manager.delete(entidade, { userId });
        apagados[nome] = r.affected ?? 0;
      }
      return apagados;
    });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { email } });
  }

  /**
   * Única via que traz o passwordHash, que a entidade marca como select: false.
   * Usado só na autenticação — em qualquer outro lugar o hash não deve trafegar.
   */
  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async create(data: Partial<User>): Promise<User> {
    const user = this.usersRepository.create(data);
    return this.usersRepository.save(user);
  }

  async update(id: string, data: Partial<User>): Promise<User> {
    await this.usersRepository.update(id, data);
    return this.findById(id) as Promise<User>;
  }

  async delete(id: string): Promise<void> {
    await this.usersRepository.delete(id);
  }
}
