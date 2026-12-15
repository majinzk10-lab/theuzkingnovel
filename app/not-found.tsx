import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel mx-auto max-w-md p-6 text-center">
      <p className="text-4xl font-black">404</p>
      <p className="mt-2 text-sm text-dim">
        Esta página ou obra não foi encontrada. Ela pode ter sido removida
        ou o link está errado.
      </p>
      <Link href="/" className="btn-primary mt-4 inline-flex">
        Voltar para o início
      </Link>
    </div>
  );
}
