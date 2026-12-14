import { ReportForm } from "@/components/ReportForm";

export default function DireitosPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <article className="space-y-4 text-sm leading-relaxed text-white/80">
        <h1 className="text-xl font-black text-white">Direitos e denúncia</h1>
        <p>
          O TheuzKingNovel só trabalha com novels próprias, licenciadas,
          autorizadas pelo autor/editora ou em domínio público. Quem adiciona
          uma obra declara o tipo de direito e se responsabiliza pela declaração.
        </p>
        <p>
          Se você é autor, editora ou representante e encontrou uma obra sua
          publicada sem autorização, envie a denúncia abaixo com as informações
          que comprovem a titularidade. A obra denunciada pode ser ocultada
          durante a análise e removida se a infração for confirmada.
        </p>
        <p>
          Também aceitamos denúncias de conteúdo +18 sem marcação, spam e abuso.
        </p>
      </article>
      <ReportForm />
    </div>
  );
}
