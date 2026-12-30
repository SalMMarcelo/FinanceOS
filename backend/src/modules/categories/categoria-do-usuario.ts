import { BadRequestException } from '@nestjs/common';
import { EntityManager, IsNull } from 'typeorm';
import { Category } from './entities/category.entity';

/**
 * Categoria que o usuário pode usar: dele ou do sistema (userId nulo). Sem
 * isso, quem soubesse o id de uma categoria alheia gravava nela e recebia de
 * volta o nome — um vazamento entre usuários. Vale para todo `categoryId`
 * que chega de fora; `null`/ausente passa (tirar ou não pôr categoria).
 */
export async function garantirCategoriaDoUsuario(
  manager: EntityManager,
  userId: string,
  categoryId?: string | null,
): Promise<void> {
  if (!categoryId) return;
  const categoria = await manager.findOne(Category, {
    where: [
      { id: categoryId, userId },
      { id: categoryId, userId: IsNull() },
    ],
    select: ['id'],
  });
  if (!categoria) throw new BadRequestException('Categoria não encontrada');
}
