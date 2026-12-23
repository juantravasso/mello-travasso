import assert from "node:assert/strict";
import { test } from "node:test";
import { encerraPeloAparelho, lerComandoDaEquipe } from "./assistente";
import { textoDoAtendente } from "./uazapi";

test("comando da equipe: só as formas exatas; encerrar projeto continua sendo conversa", () => {
  assert.deepEqual(lerComandoDaEquipe("ENCERRAR 1a2b3"), { tipo: "encerrar", codigo: "1a2b3" });
  assert.deepEqual(lerComandoDaEquipe("*Encerrar atendimento*"), { tipo: "encerrar" });
  assert.deepEqual(lerComandoDaEquipe("Atendimentos"), { tipo: "listar" });
  for (const t of ["encerrar projeto", "encerra o projeto casa do zé", "encerrar 12", "encerrar casa"]) assert.equal(lerComandoDaEquipe(t), null, t);
});

test("#encerrar pelo aparelho: só a mensagem inteira", () => {
  assert.ok(encerraPeloAparelho(" #Encerrar "));
  assert.ok(encerraPeloAparelho("# encerrar atendimento"));
  assert.equal(encerraPeloAparelho("vou encerrar"), false);
  assert.equal(textoDoAtendente({ message: { text: "#encerrar" } }), "#encerrar");
  assert.equal(textoDoAtendente(null), "");
});
