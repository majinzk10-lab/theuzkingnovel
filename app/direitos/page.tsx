import { ReportForm } from "@/components/ReportForm";

export default function DireitosPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <article className="space-y-4 text-sm leading-relaxed text-ink/90">
        <h1 className="page-title">Direitos e denúncia</h1>
        <p>
          O TK NOVELS só trabalha com novels, mangás, manhwas e manhuas
          próprios, licenciados, autorizados pelo autor/editora ou em
          domínio público. Quem adiciona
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
