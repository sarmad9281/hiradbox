<?php
/**
 * روتر سبک با همان الگوهای Hono: مسیرهای ثابت و پارامتر :id
 * الگو فقط در سطح یک segment پارامتر می‌پذیرد (مثل /users/:id).
 */
declare(strict_types=1);

namespace HiradBox\Http;

final class Router
{
    /** @var array<string, list<array{pattern:string, regex:string, names:list<string>, handler:callable}>> */
    private array $routes = [];

    public function add(string $method, string $pattern, callable $handler): void
    {
        $names = [];
        $regex = preg_replace_callback(
            '#:([A-Za-z_][A-Za-z0-9_]*)#',
            function (array $m) use (&$names): string {
                $names[] = $m[1];
                return '([^/]+)';
            },
            $pattern,
        );
        $regex = '#^' . $regex . '$#';
        $this->routes[strtoupper($method)][] = [
            'pattern' => $pattern,
            'regex' => $regex,
            'names' => $names,
            'handler' => $handler,
        ];
    }

    public function get(string $p, callable $h): void { $this->add('GET', $p, $h); }
    public function post(string $p, callable $h): void { $this->add('POST', $p, $h); }
    public function put(string $p, callable $h): void { $this->add('PUT', $p, $h); }
    public function patch(string $p, callable $h): void { $this->add('PATCH', $p, $h); }
    public function delete(string $p, callable $h): void { $this->add('DELETE', $p, $h); }

    /**
     * @return array{handler:callable, params:array<string,string>}|null
     */
    public function match(string $method, string $path): ?array
    {
        foreach ($this->routes[$method] ?? [] as $route) {
            if (preg_match($route['regex'], $path, $m)) {
                $params = [];
                foreach ($route['names'] as $i => $name) {
                    $params[$name] = rawurldecode($m[$i + 1]);
                }
                return ['handler' => $route['handler'], 'params' => $params];
            }
        }
        return null;
    }
}
