const express = require("express");
const { authRequired } = require("../middleware/auth");
const { listarTarifas, buscarTarifa } = require("../tarifas");

const router = express.Router();

// GET /api/tarifas → tablas completas (para sugerir el precio al aprobar)
router.get("/", authRequired(["desarrollo_social", "recaudacion"]), (_req, res) => {
  res.json(listarTarifas());
});

// GET /api/tarifas/buscar?origen=CALVILLO&destino=SAN TADEO
router.get("/buscar", authRequired(["desarrollo_social", "recaudacion"]), (req, res) => {
  const { origen, destino } = req.query;
  if (!origen || !destino) return res.status(400).json({ error: "Indica origen y destino." });
  res.json(buscarTarifa(String(origen), String(destino)));
});

module.exports = router;
