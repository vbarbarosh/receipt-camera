// The one place that reads the environment.
function make_config(env)
{
    return {
        port: Number(env.PORT ?? 8080),
        rembg_model: env.REMBG_MODEL || 'u2net',
    };
}

module.exports = make_config(process.env);
