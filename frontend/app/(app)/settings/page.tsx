'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Header from '@/components/layout/Header';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import api from '@/lib/api';
import { useAuthStore } from '@/store/auth.store';
import { HiExclamation } from 'react-icons/hi';

const PALAVRA = 'ZERAR';

const oQueSome = [
  'contas e saldos',
  'transações, transferências e agendadas',
  'cartões e faturas',
  'parcelamentos e contas recorrentes',
  'orçamentos e metas',
  'investimentos e cotações informadas',
  'categorias que você criou',
];

export default function SettingsPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [modalOpen, setModalOpen] = useState(false);
  const [digitado, setDigitado] = useState('');
  const [apagando, setApagando] = useState(false);

  const fechar = () => {
    setModalOpen(false);
    setDigitado('');
  };

  const zerar = async () => {
    setApagando(true);
    try {
      await api.post('/users/profile/zerar-dados', { confirmacao: digitado });
      fechar();
      alert('Pronto: seus dados foram apagados. Você pode começar a cadastrar do zero.');
      router.push('/accounts');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string | string[] } } };
      const msg = e.response?.data?.message;
      alert(Array.isArray(msg) ? msg.join('\n') : msg ?? 'Erro ao apagar os dados');
    } finally {
      setApagando(false);
    }
  };

  return (
    <div className="flex-1">
      <Header title="Configurações" subtitle={user?.email} />

      <div className="p-4 sm:p-6 max-w-2xl">
        <Card>
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-red-50 text-red-500 shrink-0">
              <HiExclamation className="h-5 w-5" />
            </div>
            <div className="flex-1">
              <p className="font-semibold text-gray-900">Apagar todos os meus dados</p>
              <p className="text-sm text-gray-500 mt-1">
                Recomeça do zero mantendo seu login. Somem {oQueSome.join(', ')}. As categorias padrão
                continuam. <span className="font-medium text-gray-700">Não dá para desfazer.</span>
              </p>
              <div className="mt-4">
                <Button variant="danger" size="sm" onClick={() => setModalOpen(true)}>
                  Apagar todos os meus dados
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>

      <Modal isOpen={modalOpen} onClose={fechar} title="Apagar todos os dados?" size="sm">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">Isto apaga, sem volta:</p>
          <ul className="text-sm text-gray-600 list-disc pl-5 space-y-0.5">
            {oQueSome.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <Input
            label={`Digite ${PALAVRA} para confirmar`}
            value={digitado}
            onChange={(e) => setDigitado(e.target.value)}
            autoComplete="off"
          />
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="secondary" fullWidth onClick={fechar}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              fullWidth
              loading={apagando}
              disabled={digitado !== PALAVRA}
              onClick={zerar}
            >
              Apagar tudo
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
