export default function TermosPage() {
  return (
    <article className="prose-invert max-w-3xl space-y-4 text-sm leading-relaxed text-ink/90">
      <h1 className="page-title">Termos de uso</h1>
      <p>
        O TK NOVELS é uma plataforma de leitura gratuita de novels, mangás,
        manhwas e manhuas. Ao usar o site, você concorda com estes termos.
      </p>
      <h2 className="font-bold text-white">Obras permitidas</h2>
      <p>
        Só podem ser publicadas obras próprias, licenciadas, autorizadas pelo
        autor/editora ou em domínio público, com declaração de direitos de
        quem adiciona. É proibido publicar obra protegida sem autorização,
        conteúdo ilegal ou que viole direitos de terceiros. Obras infratoras
        podem ser removidas e a conta, suspensa.
      </p>
      <h2 className="font-bold text-white">Conta e chave de API</h2>
      <p>
        Cada usuário é responsável pela própria conta e pela própria chave
        de API cadastrada (NVIDIA). A chave é usada somente para gerar capas
        com IA quando o usuário pede — nas obras dele e, com consentimento
        de doação, nas obras de outras pessoas — com limite opcional e
        revogação a qualquer momento. O consumo e os limites da API são da
        conta de cada usuário na NVIDIA. A tradução dos capítulos não usa a
        chave do usuário: ela é feita pelo Muse, depois da aprovação do
        admin.
      </p>
      <h2 className="font-bold text-white">Categoria +18</h2>
      <p>
        Conteúdo +18 é destinado exclusivamente a maiores de 18 anos, com
        confirmação de idade. Menores não devem acessar essa categoria.
      </p>
      <h2 className="font-bold text-white">Traduções, capas e imagens</h2>
      <p>
        A obra entra no ar na hora; a tradução dos capítulos é feita pelo
        Muse depois da aprovação do admin e pode conter erros. Os capítulos
        traduzidos ficam salvos e são exibidos para todos os leitores, que
        também podem ler a versão original quando ela existe. Alguns
        capítulos traduzidos podem trazer imagens das cenas. As capas
        geradas por IA usam a chave NVIDIA de quem pediu a geração. Quem
        ajuda a traduzir aparece no ranking de colaboradores apenas com
        números de contribuição; o ranking de leitores mostra nome, foto,
        XP e capítulos lidos de quem lê no site.
      </p>
      <h2 className="font-bold text-white">Conduta</h2>
      <p>
        É proibido spam, assédio, tentativa de invadir contas ou chaves de
        outros usuários, e qualquer uso que prejudique o site ou a comunidade.
      </p>
      <p className="text-dim">
        Estes termos são um modelo inicial e devem ser revisados pelo
        responsável pelo site antes da divulgação pública.
      </p>
    </article>
  );
}
