const axios = require('axios');

module.exports = async function getPrice() {
    try {
        const res = await axios.get(process.env.COINGECKO_API);
        return res.data["flare-networks"].usd;
    } catch {
        return 0;
    }
};
