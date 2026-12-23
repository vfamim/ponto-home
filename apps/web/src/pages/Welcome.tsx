import { Link } from 'react-router-dom';
import { Icon, ui, type IconName } from '@/components/ui';

function Choice({ to, icon, title, detail, main = false }: { to: string; icon: IconName; title: string; detail: string; main?: boolean }) {
  return (
    <Link to={to}
      className={`flex items-center gap-4 rounded-3xl p-6 active:opacity-80 ${main ? 'min-h-32 bg-brand text-white' : 'min-h-23 bg-white'}`}>
      <Icon name={icon} className={main ? 'size-10' : 'size-7.5'} />
      <span className="flex-1">
        <span className={`block font-bold ${main ? 'text-2xl' : 'text-xl'}`}>{title}</span>
        <span className={main ? 'text-[#e3f3e9]' : 'text-sub'}>{detail}</span>
      </span>
      <Icon name="right" />
    </Link>
  );
}

export default function WelcomePage() {
  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-5">
      <p className="flex min-h-11 items-center gap-2.5 text-xl font-bold text-brand">
        <Icon name="clock" className="size-7" />
        Ponto Home
      </p>
      <h1 className={`${ui.title} mt-auto`}>Quem está usando?</h1>
      <Choice main to="/worker" icon="clock" title="Bater meu ponto" detail="Entro com meu PIN" />
      <Choice to="/admin" icon="people" title="Sou responsável" detail="Entro com e-mail e senha" />
    </main>
  );
}
