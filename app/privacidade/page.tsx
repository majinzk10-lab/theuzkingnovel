export default function PrivacidadePage() {
  return (
    <article className="max-w-3xl space-y-4 text-sm leading-relaxed text-white/80">
      <h1 className="text-xl font-black text-white">Privacidade</h1>
      <p>
        Esta página explica, em linguagem simples, quais dados o TheuzKingNovel
        guarda e para quê, em linha com a LGPD.
      </p>
      <h2 className="font-bold text-white">Dados da conta</h2>
      <p>
        E-mail, nome de usuário, favoritos, histórico de leitura, marcadores,
        avaliações e comentários — usados para o funcionamento da sua estante e
        da comunidade. A confirmação de maioridade (+18) é guardada como um
        sim/não no perfil.
      </p>
      <h2 className="font-bold text-white">Chave NVIDIA</h2>
      <p>
        Se você cadastrar sua chave da NVIDIA API, ela é guardada criptografada
        (AES-GCM) no servidor, nunca aparece no navegador além de mascarada,
        nunca é registrada em logs e só é usada nas traduções e imagens que
        você pedir, com seu consentimento. Você pode revogar a qualquer
        momento na aba Tradução; ao revogar, nenhuma tradução nova usa sua chave.
      </p>
      <h2 className="font-bold text-white">O que é público</h2>
      <p>
        Nome de usuário, obras publicadas, comentários, crédito de tradução e
        números do ranking (capítulos/caracteres traduzidos) são visíveis para
        outros leitores. E-mail, histórico de leitura e chave de API nunca são públicos.
      </p>
      <h2 className="font-bold text-white">Seus direitos</h2>
      <p>
        Você pode pedir acesso, correção ou exclusão dos seus dados pessoais
        pelos canais do site. A exclusão da conta remove perfil, favoritos,
        histórico e credencial de API; obras e traduções já publicadas podem
        ser mantidas de forma anonimizada para não quebrar a leitura da comunidade,
        salvo pedido de remoção por direitos (veja a página de direitos).
      </p>
      <p className="text-white/50">
        Modelo inicial: revise com o responsável pelo site e informe um canal
        de contato real antes da divulgação pública.
      </p>
    </article>
  );
}
