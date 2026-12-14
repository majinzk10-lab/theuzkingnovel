export default function TermosPage() {
  return (
    <article className="prose-invert max-w-3xl space-y-4 text-sm leading-relaxed text-ink/90">
      <h1 className="page-title">Termos de uso</h1>
      <p>
        O TheuzKingNovel é uma plataforma de leitura gratuita e tradução
        comunitária de novels. Ao usar o site, você concorda com estes termos.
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
        Cada usuário é responsável pela própria conta e pelas próprias
        chaves de API cadastradas (NVIDIA e/ou Gemini). Cada chave é usada
        somente nas traduções e imagens que o próprio usuário pedir com
        aquele provedor, com consentimento, limite opcional e revogação a
        qualquer momento. O consumo e os limites da API são da conta de
        cada usuário no provedor escolhido.
      </p>
      <h2 className="font-bold text-white">Categoria +18</h2>
      <p>
        Conteúdo +18 é destinado exclusivamente a maiores de 18 anos, com
        confirmação de idade. Menores não devem acessar essa categoria.
      </p>
      <h2 className="font-bold text-white">Traduções e imagens por IA</h2>
      <p>
        Traduções e ilustrações são geradas por inteligência artificial e podem
        conter erros. Elas são salvas no capítulo e exibidas para todos os
        leitores. O crédito de quem traduziu com a própria API aparece na obra
        e no ranking, apenas com números de contribuição.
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
