// ============================================================
//  CONFIGURAÇÃO DO SUPABASE
// ------------------------------------------------------------
//  COMO PREENCHER:
//   1. Abra https://supabase.com/dashboard e escolha seu projeto.
//   2. No menu lateral, clique em "Project Settings" (engrenagem).
//   3. Clique em "API".
//   4. Copie o valor de "Project URL" e cole em url, abaixo.
//   5. Copie a chave "anon public" e cole em anonKey, abaixo.
//   6. Salve este arquivo.
//
//  OPÇÃO "exigirLogin": com true (recomendado), o login na nuvem é
//  obrigatório e TUDO que for cadastrado no site é salvo automaticamente
//  na nuvem — nada fica preso a um navegador. Defina false apenas se quiser
//  abrir sem login para qualquer pessoa (nesse caso, quem não logar guarda
//  os dados apenas no próprio navegador).
//
//  CONTROLE DE ACESSO: o administrador (primeiro usuário do banco) libera ou
//  bloqueia usuários no menu "☰ Ações → 👥 Gerenciar acessos". Usuários
//  liberados acessam o sistema em modo somente leitura.
//
//  A chave "anon public" pode ficar no site: ela só permite o que
//  as regras de segurança (RLS) do banco autorizarem.
//  NUNCA use aqui a chave "service_role".
// ============================================================

window.SUPABASE_CONFIG = {
  url: 'https://bjotomlvdyytbimglxvl.supabase.co',
  anonKey: 'sb_publishable_h6DobyTUN1zW09IF7eoVnQ_Cos1B6g5',

  // true = exige login na nuvem para usar o sistema e salva TUDO na nuvem.
  // Para o controle de acesso (administrador libera os demais usuários),
  // mantenha true. Defina false apenas se quiser abrir sem login (nesse caso,
  // quem não logar guarda os dados somente no próprio navegador).
  exigirLogin: true,
};
