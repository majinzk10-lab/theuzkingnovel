export default function PrivacidadePage() {
  return (
    <article className="max-w-3xl space-y-4 text-sm leading-relaxed text-ink/90">
      <h1 className="page-title">Privacidade</h1>
      <p>
        Esta página explica, em linguagem simples, quais dados o TK NOVELS
        guarda e para quê, em linha com a LGPD.
      </p>
      <h2 className="font-bold text-white">Dados da conta</h2>
      <p>
        E-mail, nome de usuário, foto de perfil (enviada por você ou avatar
        pronto), favoritos, histórico de leitura, marcadores, avaliações,
        comentários, recados na comunidade e os capítulos lidos que geram
        seu XP e nível — usados para o funcionamento da sua estante, do seu
        perfil e da comunidade. A confirmação de maioridade (+18) é guardada
        como um sim/não no perfil.
      </p>
      <h2 className="font-bold text-white">Chave NVIDIA</h2>
      <p>
        Se você cadastrar sua chave da NVIDIA, ela é guardada criptografada
        (AES-GCM) no servidor, nunca aparece no navegador além de mascarada,
        nunca é registrada em logs e só é usada para gerar capas com IA
        quando você pede, com seu consentimento. A tradução dos capítulos é
        feita pelo Muse e não usa a sua chave. Você pode revogar a chave a
        qualquer momento na tela Tradução; ao revogar, nenhuma capa nova usa
        sua chave.
      </p>
      <h2 className="font-bold text-white">O que é público</h2>
      <p>
        Nome de usuário, foto de perfil, obras publicadas, comentários,
        recados na comunidade, crédito de tradução e os números dos rankings
        (XP, nível e capítulos lidos no ranking de leitores; capítulos
        ajudados no ranking de colaboradores) são visíveis para outros
        leitores. E-mail, histórico detalhado de leitura e chave de API
        nunca são públicos.
      </p>
      <h2 className="font-bold text-white">Estatísticas de visitas</h2>
      <p>
        Usamos a medição de audiência da Vercel (Web Analytics) para saber
        quantas pessoas visitam o site e quais páginas são lidas. Essa
        medição é agregada e anônima: não usa cookies de rastreamento, não
        identifica você pessoalmente e não vende dados para terceiros.
      </p>
      <h2 className="font-bold text-white">Seus direitos</h2>
      <p>
        Você pode pedir acesso, correção ou exclusão dos seus dados pessoais
        pelos canais do site. A exclusão da conta remove perfil, favoritos,
        histórico e credencial de API; obras e traduções já publicadas podem
        ser mantidas de forma anonimizada para não quebrar a leitura da comunidade,
        salvo pedido de remoção por direitos (veja a página de direitos).
      </p>
      <p className="text-dim">
        Modelo inicial: revise com o responsável pelo site e informe um canal
        de contato real antes da divulgação pública.
      </p>
    </article>
  );
}
